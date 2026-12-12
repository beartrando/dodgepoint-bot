import logger from "@shared/logger";
import BotBattlesRegistry from "../../battle/bot-battles.registry";
import BotPilot from "../../../domain/battle/services/bot-pilot";
import BattleId from "../../../domain/battle/value-objects/battle-id.vo";

/** Явный выход из битвы — HTTP battle/leave, как у клиента (TASK-19). */
export type BattleLeaveRequest = (battleId: string) => Promise<void>;

/**
 * Бот выходит из битвы (HTTP battle/leave, TASK-19) — по команде matchmaking
 * (bot.leave-request: в битве только боты) или по своему решению (TASK-21, BattleDepartureUseCase). Выходит, только если участвует в битве (идёт или ждёт
 * возврата после выбывания). Запрос отправляется один раз; после него бот битвой
 * не управляет и в неё не возвращается.
 */
export class LeaveBattleUseCase {
    constructor(
        private readonly leaveRequest: BattleLeaveRequest,
        private readonly registry: BotBattlesRegistry,
        private readonly pilot: BotPilot,
    ) {
    }

    async execute(battleId: BattleId): Promise<void> {
        if (!this.registry.participates(battleId.value)) {
            return;
        }

        if (!this.registry.markLeaveRequested(battleId.value)) {
            return;
        }

        this.pilot.forget(battleId.value);

        // Повтор не нужен: битвой бот больше не управляет, а не вышедшего явно
        // engine выведет по idleTimeout.
        await this.leaveRequest(battleId.value).catch(err => {
            logger.warn({err, battleId: battleId.value}, "bot battle leave failed");
        });
    }
}

export default LeaveBattleUseCase;
