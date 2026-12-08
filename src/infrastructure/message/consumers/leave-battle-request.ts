import UseCaseInterface from "../interfaces/use-case.interface";
import BattleId from "../../../domain/battle/value-objects/battle-id.vo";
import LeaveBattleUseCase from "../../../application/use-cases/battle/leave-battle";
import logger from "@shared/logger";

/**
 * Сообщение bot.leave-request: без profileId — выйти всем ботам (в битве только
 * боты, люди ушли); с profileId — выйти этому боту (DODGEPOINT-39: уступить место людям).
 */
export type BotLeaveRequest = { battleId: string; profileId?: string };

/**
 * Команда matchmaking выйти из битвы без людей (DODGEPOINT-24). Выходят все
 * боты пула, участвующие в битве; остальные команду игнорируют.
 *
 * Получить её должен каждый экземпляр bot: при нескольких репликах у каждой
 * должна быть своя consumer group (сейчас реплика одна).
 */
export class LeaveBattleRequestConsumer implements UseCaseInterface<BotLeaveRequest> {
    constructor(
        /** Выход по каждому боту пула. */
        private readonly leaveBattle: LeaveBattleUseCase[],
    ) {
    }

    async execute(topic: string, partition: number, messages: BotLeaveRequest[]): Promise<void> {
        // по порядку: ошибка одного сообщения логируется и не мешает остальным
        for (const message of messages) {
            await this.handle(message);
        }
    }

    private async handle(message: BotLeaveRequest): Promise<void> {
        try {
            if (!message?.battleId) {
                return;
            }

            const battleId = new BattleId(message.battleId);

            await Promise.all(this.leaveBattle.map(useCase => useCase.execute(battleId, message.profileId || undefined)));
        } catch (error) {
            logger.error(`[Kafka] Failed to process bot leave request`, {
                rawValue: message?.battleId,
                error,
            });
        }
    }
}

export default LeaveBattleRequestConsumer;
