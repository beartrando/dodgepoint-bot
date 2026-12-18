import BattleId from "../../../domain/battle/value-objects/battle-id.vo";
import HttpClient from "../../../infrastructure/http/client";
import AuthService from "../../../infrastructure/auth/service";
import bearerHeaders from "../../../infrastructure/auth/helpers/bearer-headers";
import * as streamingProto from "../../../contracts/proto/streaming";
import * as battleProto from "../../../contracts/proto/battle";
import {type MessageLogger} from "@shared/persistent-logger";
import {WS_BATTLE_HANDLER} from "../../../infrastructure/persistent-logger/stream-constants";
import logger from "@shared/logger";
import type {BattleConnectObserver, ConnectGiveUpReason} from "../../../infrastructure/telemetry/battle-connect.metrics";

/** Отправка запроса в WebSocket бота (TASK-84: напрямую, без очереди). */
export type BattleRequestSender = (request: streamingProto.BattleRequest) => Promise<void>;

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

/** Ошибка в ответе gateway: code — ErrorCode (число или имя). */
type ErrorJson = { code?: number | string; details?: string };

type BattlePropertiesResponseJson = { properties?: BattlePropertiesJson; error?: ErrorJson };

/** ErrorCode.NOT_FOUND из common/error.proto. */
const NOT_FOUND = 3;

const isNotFound = (error?: ErrorJson) => error?.code === NOT_FOUND || error?.code === "NOT_FOUND";

export type ConnectToBattleConfig = {
    /** Пауза между попытками (initBattle в очереди, повтор start), с. */
    retryInterval: number;
    /** Сколько отказов на start подряд — потом initBattle заново. */
    maxStartRejections: number;
    /** Сколько раз подряд initBattle может вернуть битву в очереди (CREATED). */
    maxQueuePolls: number;
    /** Сколько раз initBattle повторяется после серий отказов на start. */
    maxInits: number;
    /**
     * Потолок паузы между повторами start, с (TASK-36): пауза после отказа растёт
     * вдвое от retryInterval — бот ждёт приёма matchmaking, а не долбит engine.
     */
    maxStartBackoff: number;
    /** Сколько секунд помнить битву, которой нет в matchmaking (TASK-36). */
    goneTtl: number;
    /**
     * Через сколько секунд без движения попытка входа считается зависшей и бросается
     * (TASK-50): например, на BattleStart не пришёл ответ. Иначе бот вечно «входит»,
     * не свободен и держит аренду в базе.
     */
    attemptStaleAfter: number;
};

export const defaultConnectToBattleConfig: ConnectToBattleConfig = {
    retryInterval: 1,
    maxStartRejections: 10,
    maxQueuePolls: 60,
    maxInits: 5,
    maxStartBackoff: 4,
    goneTtl: 3600,
    attemptStaleAfter: 30,
};

/** touchedAt — последний шаг попытки, мс (TASK-50). */
type ConnectAttempt = {
    queuePolls: number; rejections: number; inits: number; startedAt: number; startsRejected: number; touchedAt: number;
};

/**
 * Вход бота в битву тем же путём, что у клиента:
 *  1. initBattle по HTTP (gateway) с id битвы и type = BOT: пока битва в очереди (CREATED),
 *     запрос повторяется раз в retryInterval — это heartbeat очереди;
 *  2. битва сформирована (MATCHED / STARTED) — по WebSocket уходит BattleStart;
 *     отказ engine (бот ещё не принят) — повтор с паузой от retryInterval, растущей
 *     вдвое до maxStartBackoff (TASK-36), после
 *     maxStartRejections отказов — снова initBattle, после maxInits таких серий бот
 *     бросает вход и пишет причину в лог и метрику.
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
    /** Битвы, карта которых запрашивается или ждёт повтора. */
    private readonly mapRequests = new Set<string>();
    /** Битвы, которых нет в matchmaking (NotFound), и до какого момента, мс, это помнить. */
    private readonly gone = new Map<string, number>();
    private joinedAt = -Infinity;

    constructor(
        private readonly httpClient: HttpClient,
        private readonly authService: AuthService,
        private readonly send: BattleRequestSender,
        private readonly config: ConnectToBattleConfig = defaultConnectToBattleConfig,
        private readonly messageLogger?: MessageLogger,
        private readonly schedule: ConnectScheduler = defaultScheduler,
        /** Бот уже в битве или ждёт возврата в неё (registry). */
        private readonly isPlaying: () => boolean = () => false,
        private readonly now: () => number = Date.now,
        private readonly metrics?: BattleConnectObserver,
    ) {
    }

    /** Свободен (DODGEPOINT-39): не входит в битву, не играет и не ждёт возврата. */
    isFree(): boolean {
        this.dropStalled();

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

        this.metrics?.invited();
        void this.execute(battleId);
        return true;
    }

    /** Вход в битву уже идёт (TASK-84): второй возврат не нужен. */
    isJoining(battleId: string): boolean {
        return this.attempts.has(battleId);
    }

    /**
     * matchmaking ответил, что битвы нет (TASK-36): входить в неё бессмысленно, её снимки
     * (битва могла остаться в engine) бот игнорирует.
     */
    isGone(battleId: string): boolean {
        const until = this.gone.get(battleId);

        if (until === undefined) {
            return false;
        }

        if (until > this.now()) {
            return true;
        }

        this.gone.delete(battleId);
        return false;
    }

    async execute(battleId: BattleId): Promise<void> {
        const id = battleId.value;

        if (this.isGone(id)) {
            return;
        }

        const attempt = this.attempts.get(id) ?? {
            queuePolls: 0, rejections: 0, inits: 0, startedAt: this.now(), startsRejected: 0, touchedAt: this.now(),
        };

        attempt.touchedAt = this.now();
        this.attempts.set(id, attempt);

        let properties: BattlePropertiesJson | undefined;
        let error: ErrorJson | undefined;

        try {
            const response = await this.post("battle/init", {battleId: id, type: BOT_PARTICIPANT_TYPE});
            properties = response?.properties;
            error = response?.error;
        } catch (err) {
            logger.error({err}, "bot battle init failed");
        }

        if (isNotFound(error)) {
            this.gone.set(id, this.now() + this.config.goneTtl * 1000);
            this.giveUp(id, "battle_not_found");
            return;
        }

        if (!properties?.id) {
            this.giveUp(id, "init_failed");
            return;
        }

        if (properties.id !== id) {
            // Битвы уже нет — matchmaking поставил бота в новую очередь: она не нужна.
            await this.post("battle/leave", {battleId: properties.id}).catch(() => undefined);
            this.giveUp(id, "other_battle");
            return;
        }

        this.rememberMap(id, properties);

        switch (properties.status) {
            case battleProto.BattleStatus.CREATED:
                if (++attempt.queuePolls > this.config.maxQueuePolls) {
                    await this.post("battle/leave", {battleId: id}).catch(() => undefined);
                    this.giveUp(id, "queue_timeout");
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
                this.giveUp(id, "battle_over");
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
            this.metrics?.joined(this.now() - attempt.startedAt);

            await this.ensureMap(battleId);

            return;
        }

        attempt.touchedAt = this.now();
        attempt.startsRejected++;
        this.metrics?.startRejected();

        if (++attempt.rejections < this.config.maxStartRejections) {
            const backoff = Math.min(this.config.retryInterval * 2 ** (attempt.rejections - 1), this.config.maxStartBackoff);
            this.later(() => this.start(battleId), backoff);
            return;
        }

        if (++attempt.inits > this.config.maxInits) {
            this.giveUp(battleId, "start_rejected");
            return;
        }

        attempt.rejections = 0;
        this.later(() => this.execute(new BattleId(battleId)));
    }

    /**
     * Карта нужна пилоту, чтобы не упираться в стену, и за битву не меняется: свойства
     * запрашиваются, только пока её нет (TASK-29). Вызывается на каждый снимок; не
     * получилось — следующая попытка не раньше чем через retryInterval.
     */
    async ensureMap(battleId: string): Promise<void> {
        if (this.maps.has(battleId) || this.mapRequests.has(battleId)) {
            return;
        }

        this.mapRequests.add(battleId);
        await this.fetchMap(battleId);

        if (this.maps.has(battleId)) {
            this.mapRequests.delete(battleId);
        } else {
            this.later(async () => void this.mapRequests.delete(battleId));
        }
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
        const attempt = this.attempts.get(battleId);

        if (!attempt) {
            return;
        }

        attempt.touchedAt = this.now();

        const request = streamingProto.BattleRequest.create({
            start: {battleId, type: battleProto.ParticipantType.PARTICIPANT_TYPE_BOT},
        });

        void this.messageLogger?.logOut(WS_BATTLE_HANDLER, request);

        this.metrics?.startSent();

        try {
            await this.send(request);
        } catch (err) {
            // Соединения нет — ответа не будет: попытка бросится по attemptStaleAfter.
            logger.warn({err, battleId}, "bot battle start not sent");
        }
    }

    /** Карта из свойств битвы (battle/getProperties). */
    private async fetchMap(battleId: string): Promise<void> {
        try {
            await this.authService.ensureAuthenticated();

            const response: BattlePropertiesResponseJson = await this.httpClient.get(
                `battle/getProperties?battleId=${encodeURIComponent(battleId)}`,
                {headers: bearerHeaders(this.authService.accessToken)},
            );

            if (response?.properties) {
                this.rememberMap(battleId, response.properties);
            }
        } catch (err) {
            logger.error({err}, "bot battle properties failed");
        }
    }

    private rememberMap(battleId: string, properties: BattlePropertiesJson): void {
        if (properties.map?.width && properties.map?.height) {
            this.maps.set(battleId, {width: properties.map.width, height: properties.map.height});
        }
    }

    /** Бросить попытки без движения дольше attemptStaleAfter (TASK-50). */
    private dropStalled(): void {
        const limit = (this.config.attemptStaleAfter ?? defaultConnectToBattleConfig.attemptStaleAfter) * 1000;

        for (const [battleId, attempt] of [...this.attempts]) {
            if (this.now() - attempt.touchedAt >= limit) {
                this.giveUp(battleId, "stalled");
            }
        }
    }

    private giveUp(battleId: string, reason: ConnectGiveUpReason): void {
        const attempt = this.attempts.get(battleId);

        this.attempts.delete(battleId);
        this.metrics?.gaveUp(reason);
        logger.warn({
            battleId,
            reason,
            startsRejected: attempt?.startsRejected ?? 0,
            durationMs: attempt ? this.now() - attempt.startedAt : 0,
        }, "bot gave up joining battle");
    }

    /** Явный выход из битвы (TASK-19): HTTP battle/leave, как у клиента. */
    async leave(battleId: string): Promise<void> {
        await this.post("battle/leave", {battleId});
    }

    private later(callback: () => Promise<void>, delay: number = this.config.retryInterval): void {
        this.schedule(() => void callback(), delay * 1000);
    }

    private async post(uri: string, body: object): Promise<BattlePropertiesResponseJson | undefined> {
        await this.authService.ensureAuthenticated();

        return this.httpClient.post(uri, {headers: bearerHeaders(this.authService.accessToken), body});
    }
}

export default ConnectToBattleUseCase;
