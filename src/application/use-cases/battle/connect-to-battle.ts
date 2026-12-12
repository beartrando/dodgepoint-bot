import BattleId from "../../../domain/battle/value-objects/battle-id.vo";
import JobService from "../../../infrastructure/job/service";
import HttpClient from "../../../infrastructure/http/client";
import AuthService from "../../../infrastructure/auth/service";
import bearerHeaders from "../../../infrastructure/auth/helpers/bearer-headers";
import * as streamingProto from "../../../contracts/proto/streaming";
import * as battleProto from "../../../contracts/proto/battle";
import {type MessageLogger} from "@shared/persistent-logger";
import {WS_BATTLE_HANDLER} from "../../../infrastructure/persistent-logger/stream-constants";
import logger from "@shared/logger";

/** Отложенный запуск: в проде — setTimeout, в тестах — ручной. */
export type ConnectScheduler = (callback: () => void, delayMs: number) => void;

const defaultScheduler: ConnectScheduler = (callback, delayMs) => {
    setTimeout(callback, delayMs);
};

export type BattleMapSize = { width: number; height: number };

/** Свойства битвы из ответа gateway (proto3 JSON: статус — число). */
export type BattlePropertiesJson = {
    id?: string;
    status?: number;
    map?: { width?: number; height?: number };
    activePlayerIds?: string[];
    botIds?: string[];
};

/** Бот сообщает о себе при входе в битву (DODGEPOINT-10). */
const BOT_PARTICIPANT_TYPE = "PARTICIPANT_TYPE_BOT";

type BattlePropertiesResponseJson = { properties?: BattlePropertiesJson };

export type ConnectToBattleConfig = {
    /** Пауза между попытками (initBattle в очереди, повтор start), с. */
    retryInterval: number;
    /** Сколько отказов на start подряд — потом initBattle заново. */
    maxStartRejections: number;
    /** Сколько раз подряд initBattle может вернуть битву в очереди (CREATED). */
    maxQueuePolls: number;
    /** Сколько раз initBattle повторяется после серий отказов на start. */
    maxInits: number;
};

export const defaultConnectToBattleConfig: ConnectToBattleConfig = {
    retryInterval: 1,
    maxStartRejections: 10,
    maxQueuePolls: 60,
    maxInits: 5,
};

type ConnectAttempt = { queuePolls: number; rejections: number; inits: number };

/**
 * Вход бота в битву тем же путём, что у клиента:
 *  1. initBattle по HTTP (gateway) с id битвы и type = BOT: пока битва в очереди (CREATED),
 *     запрос повторяется раз в retryInterval — это heartbeat очереди;
 *  2. битва сформирована (MATCHED / STARTED) — по WebSocket уходит BattleStart;
 *     отказ engine (бот ещё не принят) — повтор через retryInterval, после
 *     maxStartRejections отказов — снова initBattle.
 * Карта арены берётся из свойств битвы: в BattleObject её нет.
 */
export class ConnectToBattleUseCase {
    /**
     * Сколько мс после принятого BattleStart бот считается занятым, пока не пришёл
     * первый снимок битвы (тогда занятость видна по registry).
     */
    static readonly JOIN_GRACE_MS = 5000;

    private readonly attempts = new Map<string, ConnectAttempt>();
    private readonly maps = new Map<string, BattleMapSize>();
    private joinedAt = -Infinity;

    constructor(
        private readonly httpClient: HttpClient,
        private readonly authService: AuthService,
        private readonly jobService: JobService,
        private readonly websocketSendEventTopic: string,
        private readonly config: ConnectToBattleConfig = defaultConnectToBattleConfig,
        private readonly messageLogger?: MessageLogger,
        private readonly schedule: ConnectScheduler = defaultScheduler,
        /** Бот уже в битве или ждёт возврата в неё (registry). */
        private readonly isPlaying: () => boolean = () => false,
        private readonly now: () => number = Date.now,
    ) {
    }

    /** Свободен (DODGEPOINT-39): не входит в битву, не играет и не ждёт возврата. */
    isFree(): boolean {
        return this.attempts.size === 0
            && !this.isPlaying()
            && this.now() - this.joinedAt >= ConnectToBattleUseCase.JOIN_GRACE_MS;
    }

    /**
     * Приглашение matchmaking (bot.connecting-request) в новую битву: идёт только
     * свободный бот. true — пошёл.
     */
    async invite(battleId: BattleId): Promise<boolean> {
        if (!this.isFree()) {
            return false;
        }

        void this.execute(battleId);
        return true;
    }

    async execute(battleId: BattleId): Promise<void> {
        const id = battleId.value;
        const attempt = this.attempts.get(id) ?? {queuePolls: 0, rejections: 0, inits: 0};

        this.attempts.set(id, attempt);

        let properties: BattlePropertiesJson | undefined;

        try {
            properties = (await this.post("battle/init", {battleId: id, type: BOT_PARTICIPANT_TYPE}))?.properties;
        } catch (err) {
            logger.error({err}, "bot battle init failed");
        }

        if (!properties?.id) {
            this.giveUp(id);
            return;
        }

        if (properties.id !== id) {
            // Битвы уже нет — matchmaking поставил бота в новую очередь: она не нужна.
            await this.post("battle/leave", {battleId: properties.id}).catch(() => undefined);
            this.giveUp(id);
            return;
        }

        this.rememberMap(id, properties);

        switch (properties.status) {
            case battleProto.BattleStatus.CREATED:
                if (++attempt.queuePolls > this.config.maxQueuePolls) {
                    await this.post("battle/leave", {battleId: id}).catch(() => undefined);
                    this.giveUp(id);
                    return;
                }

                this.later(() => this.execute(battleId));
                return;

            case battleProto.BattleStatus.MATCHED:
            case battleProto.BattleStatus.READY:
            case battleProto.BattleStatus.STARTED:
                attempt.queuePolls = 0;
                attempt.rejections = 0;
                await this.start(id);
                return;

            default:
                this.giveUp(id);
        }
    }

    /** Ответ streaming на BattleStart. */
    async startResult(battleId: string, accepted: boolean): Promise<void> {
        const attempt = this.attempts.get(battleId);

        if (!attempt) {
            return;
        }

        if (accepted) {
            this.attempts.delete(battleId);
            this.joinedAt = this.now();

            if (!this.maps.has(battleId)) {
                await this.properties(battleId);
            }

            return;
        }

        if (++attempt.rejections < this.config.maxStartRejections) {
            this.later(() => this.start(battleId));
            return;
        }

        if (++attempt.inits > this.config.maxInits) {
            this.giveUp(battleId);
            return;
        }

        attempt.rejections = 0;
        this.later(() => this.execute(new BattleId(battleId)));
    }

    map(battleId: string): BattleMapSize | undefined {
        return this.maps.get(battleId);
    }

    /** Битва завершилась. */
    forget(battleId: string): void {
        this.attempts.delete(battleId);
        this.maps.delete(battleId);
    }

    private async start(battleId: string): Promise<void> {
        if (!this.attempts.has(battleId)) {
            return;
        }

        const request = streamingProto.BattleRequest.create({start: {battleId}});

        void this.messageLogger?.logOut(WS_BATTLE_HANDLER, request);

        await this.jobService.enqueue(this.websocketSendEventTopic, request);
    }

    /** Свойства битвы (battle/getProperties); карта запоминается. Ошибка — undefined. */
    async properties(battleId: string): Promise<BattlePropertiesJson | undefined> {
        try {
            await this.authService.ensureAuthenticated();

            const response: BattlePropertiesResponseJson = await this.httpClient.get(
                `battle/getProperties?battleId=${encodeURIComponent(battleId)}`,
                {headers: bearerHeaders(this.authService.accessToken)},
            );

            if (response?.properties) {
                this.rememberMap(battleId, response.properties);
            }

            return response?.properties;
        } catch (err) {
            logger.error({err}, "bot battle properties failed");
            return undefined;
        }
    }

    private rememberMap(battleId: string, properties: BattlePropertiesJson): void {
        if (properties.map?.width && properties.map?.height) {
            this.maps.set(battleId, {width: properties.map.width, height: properties.map.height});
        }
    }

    private giveUp(battleId: string): void {
        this.attempts.delete(battleId);
    }

    /** Явный выход из битвы (TASK-19): HTTP battle/leave, как у клиента. */
    async leave(battleId: string): Promise<void> {
        await this.post("battle/leave", {battleId});
    }

    private later(callback: () => Promise<void>): void {
        this.schedule(() => void callback(), this.config.retryInterval * 1000);
    }

    private async post(uri: string, body: object): Promise<BattlePropertiesResponseJson | undefined> {
        await this.authService.ensureAuthenticated();

        return this.httpClient.post(uri, {headers: bearerHeaders(this.authService.accessToken), body});
    }
}

export default ConnectToBattleUseCase;
