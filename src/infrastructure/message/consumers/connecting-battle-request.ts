import UseCaseInterface from "../interfaces/use-case.interface";
import BattleId from "../../../domain/battle/value-objects/battle-id.vo";
import ConnectToBattleUseCase from "../../../application/use-cases/battle/connect-to-battle";
import logger from "@shared/logger";

/**
 * Сообщение bot.connecting-request: matchmaking зовёт ботов в созданную битву
 * (DODGEPOINT-14), по одному сообщению на slot. Без slot — бот 0.
 */
export type BotConnectingRequest = { battleId: string; slot?: number };

/**
 * Позвать в битву бота пула slot % размер пула. Идёт, только если свободен
 * (DODGEPOINT-39): бот одновременно в одной битве, в новую заходят все свободные.
 */
export class ConnectingBattleRequestConsumer implements UseCaseInterface<BotConnectingRequest> {
    constructor(
        /** Вход в битву по каждому боту пула, индекс — slot. */
        private readonly connectToBattle: ConnectToBattleUseCase[],
    ) {
    }

    async execute(topic: string, partition: number, messages: BotConnectingRequest[]): Promise<void> {
        // по порядку: ошибка одного сообщения логируется и не мешает остальным
        for (const message of messages) {
            await this.handle(message);
        }
    }

    private async handle(message: BotConnectingRequest): Promise<void> {
        try {
            if (!message?.battleId || !this.connectToBattle.length) {
                return;
            }

            const slot = Number.isInteger(message.slot) && message.slot! >= 0 ? message.slot! : 0;

            await this.connectToBattle[slot % this.connectToBattle.length].invite(new BattleId(message.battleId));
        } catch (error) {
            logger.error(`[Kafka] Failed to process message`, {
                rawValue: message?.battleId,
                error,
            });
        }
    }
}

export default ConnectingBattleRequestConsumer;
