import logger from "@shared/logger";
import BattleId from "../../domain/battle/value-objects/battle-id.vo";
import {BotIdentity, BotIdentityRepository} from "./bot-identity.repository";

/** Поднятый бот: своё устройство, вход, WebSocket и цикл управления. */
export interface FleetBot {
    start(): Promise<void>;

    stop(): Promise<void>;

    /** Свободен: не входит в битву, не играет, не ждёт возврата. */
    isFree(): boolean;

    /** Приглашение в битву; true — пошёл. */
    invite(battleId: BattleId): Promise<boolean>;

    /** Отправить запрос в свой WebSocket (задача pg-boss). */
    deliver(request: object): Promise<void>;

    /** Профиль бота (после входа). */
    profileId(): Promise<string | null>;
}

export type BotFactory = (identity: BotIdentity) => FleetBot;

export type BotFleetConfig = {
    /** Экземпляр бот-сервиса — владелец аренды ботов. */
    owner: string;
    /** Аренда бота в базе, с: продлевается каждые reapInterval, без продления бот свободен. */
    leaseTtl: number;
    /** Сколько секунд свободный бот ждёт нового приглашения, прежде чем погаснуть. */
    idleTimeout: number;
    /** Сколько секунд ждать подъёма бота (вход, WebSocket); дольше — приглашение не удалось. */
    startTimeout: number;
};

type Entry = {
    bot: FleetBot;
    /** Поднимается и ещё не получил своё приглашение — не трогать. */
    starting: boolean;
    /** С какого момента свободен, мс; null — занят. */
    freeSince: number | null;
};

/**
 * Боты по требованию (TASK-50) вместо пула. На приглашение matchmaking идёт:
 *  1. свободный уже поднятый бот;
 *  2. иначе свободный бот из базы (атомарный захват с арендой) — поднимается;
 *  3. иначе новый бот (новый UUID → anonymousSignIn → новый профиль).
 * Бот, свободный дольше idleTimeout, гасится (соединение закрыто) и освобождается в базе.
 * В простое не поднято ни одного бота.
 */
export class BotFleet {
    private readonly live = new Map<string, Entry>();

    constructor(
        private readonly repository: BotIdentityRepository,
        private readonly factory: BotFactory,
        private readonly config: BotFleetConfig,
        private readonly now: () => number = Date.now,
    ) {
    }

    /** Поднятые боты. */
    size(): number {
        return this.live.size;
    }

    /** Поднятые и свободные. */
    free(): number {
        return [...this.live.values()].filter(entry => !entry.starting && entry.bot.isFree()).length;
    }

    /** true — бот пошёл в битву. Ошибка подъёма бота — исключение. */
    async invite(battleId: BattleId): Promise<boolean> {
        for (const entry of this.live.values()) {
            if (!entry.starting && entry.bot.isFree() && await entry.bot.invite(battleId)) {
                entry.freeSince = null;
                return true;
            }
        }

        const identity = await this.repository.claim(this.config.owner, this.config.leaseTtl)
            ?? await this.repository.create(this.config.owner, this.config.leaseTtl);
        const bot = this.factory(identity);
        const entry: Entry = {bot, starting: true, freeSince: null};

        this.live.set(identity.id, entry);

        try {
            await this.withTimeout(bot.start(), this.config.startTimeout, `bot ${identity.id} start`);
            void this.rememberProfile(identity, bot);

            return await bot.invite(battleId);
        } catch (err) {
            await this.retire(identity.id);
            throw err;
        } finally {
            entry.starting = false;
        }
    }

    /** Запрос в WebSocket бота; бот уже погашен — запрос не нужен. */
    async deliver(botId: string, request: object): Promise<void> {
        const entry = this.live.get(botId);

        if (!entry) {
            logger.info({botId}, "bot is gone, websocket request dropped");
            return;
        }

        await entry.bot.deliver(request);
    }

    /**
     * Раз в reapInterval: погасить ботов, свободных дольше idleTimeout, и продлить
     * аренду остальных.
     */
    async reap(): Promise<void> {
        const now = this.now();

        for (const [id, entry] of [...this.live]) {
            if (entry.starting || !entry.bot.isFree()) {
                entry.freeSince = null;
                continue;
            }

            entry.freeSince ??= now;

            if (now - entry.freeSince >= this.config.idleTimeout * 1000) {
                await this.retire(id);
            }
        }

        await this.repository.extend(this.config.owner, [...this.live.keys()], this.config.leaseTtl)
            .catch(err => logger.error({err}, "bot lease extend failed"));
    }

    /** Погасить всех (остановка сервиса). */
    async stop(): Promise<void> {
        await Promise.all([...this.live.keys()].map(id => this.retire(id)));
    }

    private async withTimeout<T>(promise: Promise<T>, seconds: number, what: string): Promise<T> {
        let timer: NodeJS.Timeout | undefined;
        const timeout = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error(`${what} timed out after ${seconds}s`)), seconds * 1000);
        });

        try {
            return await Promise.race([promise, timeout]);
        } finally {
            clearTimeout(timer);
        }
    }

    private async retire(id: string): Promise<void> {
        const entry = this.live.get(id);

        if (!entry) {
            return;
        }

        this.live.delete(id);

        await entry.bot.stop().catch(err => logger.error({err, botId: id}, "bot stop failed"));
        await this.repository.release(this.config.owner, id)
            .catch(err => logger.error({err, botId: id}, "bot release failed"));
    }

    private async rememberProfile(identity: BotIdentity, bot: FleetBot): Promise<void> {
        try {
            const profileId = await bot.profileId();

            if (profileId && profileId !== identity.profileId) {
                await this.repository.setProfileId(identity.id, profileId);
            }
        } catch (err) {
            logger.warn({err, botId: identity.id}, "bot profile not saved");
        }
    }
}

export default BotFleet;
