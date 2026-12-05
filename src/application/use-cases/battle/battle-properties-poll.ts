import BattleId from "../../../domain/battle/value-objects/battle-id.vo";
import * as battleProto from "../../../contracts/proto/battle";
import logger from "@shared/logger";
import {BattlePropertiesJson} from "./connect-to-battle";

/** Отложенный запуск: в проде — setTimeout, в тестах — ручной. */
export type PollScheduler = (callback: () => void, delayMs: number) => void;

const defaultScheduler: PollScheduler = (callback, delayMs) => {
    setTimeout(callback, delayMs);
};

const TERMINAL_STATUSES = [
    battleProto.BattleStatus.FINISHED,
    battleProto.BattleStatus.CANCELLED,
    battleProto.BattleStatus.TIMEOUT,
];

/**
 * Опрос свойств битвы, пока бот в ней (как у фронта: battle/getProperties раз
 * в pollInterval). Последние свойства доступны через latest. Опрос прекращается,
 * когда битва завершилась (по свойствам или снимку — forget) и после выхода бота.
 *
 * Решения о выходе бот не принимает: команду выйти из битвы без людей шлёт
 * matchmaking (Kafka bot.leave-request, DODGEPOINT-24).
 */
export class BattlePropertiesPollUseCase {
    private readonly watched = new Map<string, BattlePropertiesJson | undefined>();

    constructor(
        private readonly fetchProperties: (battleId: string) => Promise<BattlePropertiesJson | undefined>,
        /** Как часто запрашивать свойства, с. */
        private readonly pollInterval: number,
        private readonly schedule: PollScheduler = defaultScheduler,
    ) {
    }

    /** Бот в битве: начать опрос (повторный вызов ничего не меняет). */
    watch(battleId: BattleId): void {
        if (this.watched.has(battleId.value)) {
            return;
        }

        this.watched.set(battleId.value, undefined);
        this.later(battleId);
    }

    /** Битва завершилась или бот из неё ушёл. */
    forget(battleId: string): void {
        this.watched.delete(battleId);
    }

    isWatching(battleId: string): boolean {
        return this.watched.has(battleId);
    }

    /** Последние полученные свойства битвы. */
    latest(battleId: string): BattlePropertiesJson | undefined {
        return this.watched.get(battleId);
    }

    private async poll(battleId: BattleId): Promise<void> {
        if (!this.watched.has(battleId.value)) {
            return;
        }

        let properties: BattlePropertiesJson | undefined;

        try {
            properties = await this.fetchProperties(battleId.value);
        } catch (err) {
            logger.error({err}, "bot battle properties failed");
        }

        if (!this.watched.has(battleId.value)) {
            return; // забыта, пока шёл запрос
        }

        if (properties) {
            if (properties.status !== undefined && TERMINAL_STATUSES.includes(properties.status)) {
                this.forget(battleId.value);
                return;
            }

            this.watched.set(battleId.value, properties);
        }

        this.later(battleId);
    }

    private later(battleId: BattleId): void {
        this.schedule(() => void this.poll(battleId), this.pollInterval * 1000);
    }
}

export default BattlePropertiesPollUseCase;
