import BattleId from "../../../domain/battle/value-objects/battle-id.vo";
import * as battleProto from "../../../contracts/proto/battle";
import logger from "@shared/logger";

/** Отложенный запуск: в проде — setTimeout, в тестах — ручной. */
export type HumanlessScheduler = (callback: () => void, delayMs: number) => void;

const defaultScheduler: HumanlessScheduler = (callback, delayMs) => {
    setTimeout(callback, delayMs);
};

/** Что нужно из свойств битвы (proto3 JSON ответа gateway). */
export type HumanlessProperties = {
    status?: number;
    activePlayerIds?: string[];
    botIds?: string[];
};

export type HumanlessLeaveConfig = {
    /** Как часто запрашивать свойства битвы, с. */
    pollInterval: number;
    /** Сколько секунд подряд в битве не должно быть людей, чтобы бот ушёл. */
    leaveDelay: number;
};

type Watch = {
    /** В битве уже были люди (кто-то не из bot_ids среди активных). */
    humansSeen: boolean;
    /** С какого момента людей нет, мс; null — люди есть или ещё не появлялись. */
    humanlessSince: number | null;
};

const TERMINAL_STATUSES = [
    battleProto.BattleStatus.FINISHED,
    battleProto.BattleStatus.CANCELLED,
    battleProto.BattleStatus.TIMEOUT,
];

/**
 * Выход бота из битвы, где остались только боты (DODGEPOINT-11). Решение принимает
 * сам бот, engine завершает битву, когда участников 0.
 *
 * Пока бот в битве, раз в pollInterval запрашиваются свойства битвы:
 *  - «остались только боты» — каждый из active_player_ids есть в bot_ids;
 *  - бот уходит, только если люди в битве уже были, и их нет leaveDelay секунд
 *    подряд; появился человек — отсчёт сбрасывается;
 *  - отсчёт не зависит от выбываний и возвратов самого бота;
 *  - истекло — leave (один раз), наблюдение прекращается.
 * Наблюдение заканчивается и при завершении битвы.
 */
export class HumanlessLeaveUseCase {
    private readonly watched = new Map<string, Watch>();

    constructor(
        private readonly fetchProperties: (battleId: string) => Promise<HumanlessProperties | undefined>,
        private readonly leave: (battleId: BattleId) => Promise<void>,
        private readonly config: HumanlessLeaveConfig,
        private readonly schedule: HumanlessScheduler = defaultScheduler,
        private readonly now: () => number = Date.now,
    ) {
    }

    /** Бот в битве: начать наблюдение (повторный вызов ничего не меняет). */
    watch(battleId: BattleId): void {
        if (this.watched.has(battleId.value)) {
            return;
        }

        this.watched.set(battleId.value, {humansSeen: false, humanlessSince: null});
        this.later(battleId);
    }

    /** Битва завершилась или бот из неё ушёл. */
    forget(battleId: string): void {
        this.watched.delete(battleId);
    }

    isWatching(battleId: string): boolean {
        return this.watched.has(battleId);
    }

    private async poll(battleId: BattleId): Promise<void> {
        if (!this.watched.has(battleId.value)) {
            return;
        }

        let properties: HumanlessProperties | undefined;

        try {
            properties = await this.fetchProperties(battleId.value);
        } catch (err) {
            logger.error({err}, "bot battle properties failed");
        }

        const watch = this.watched.get(battleId.value);

        if (!watch) {
            return; // забыта, пока шёл запрос
        }

        if (properties) {
            if (properties.status !== undefined && TERMINAL_STATUSES.includes(properties.status)) {
                this.forget(battleId.value);
                return;
            }

            if (this.dueToLeave(watch, properties)) {
                this.forget(battleId.value);
                await this.leave(battleId);
                return;
            }
        }

        this.later(battleId);
    }

    private dueToLeave(watch: Watch, properties: HumanlessProperties): boolean {
        const bots = new Set(properties.botIds ?? []);
        const humans = (properties.activePlayerIds ?? []).filter(id => !bots.has(id));

        if (humans.length) {
            watch.humansSeen = true;
            watch.humanlessSince = null;
            return false;
        }

        if (!watch.humansSeen) {
            return false;
        }

        const now = this.now();

        watch.humanlessSince ??= now;

        return now - watch.humanlessSince >= this.config.leaveDelay * 1000;
    }

    private later(battleId: BattleId): void {
        this.schedule(() => void this.poll(battleId), this.config.pollInterval * 1000);
    }
}

export default HumanlessLeaveUseCase;
