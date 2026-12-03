import UseCaseInterface from "../interfaces/use-case.interface";
import BattleId from "../../../domain/battle/value-objects/battle-id.vo";
import ConnectToBattleUseCase from "../../../application/use-cases/battle/connect-to-battle";
import logger from "@shared/logger";


/** Сообщение bot.connecting-request (orchestration, POST /battle/connectBot). */
export type BotConnectingRequest = { battleId: string };

export class ConnectingBattleRequestConsumer implements UseCaseInterface<BotConnectingRequest> {
    constructor(
        private readonly connectToBattleUseCase: ConnectToBattleUseCase,
    ) {
    }

    async execute(topic: string, partition: number, message: BotConnectingRequest): Promise<void> {
        try {
            if (!message?.battleId) {
                return;
            }
            void this.connectToBattleUseCase.execute(new BattleId(message.battleId));
        } catch (error) {
            logger.error(`[Kafka] Failed to process message`, {
                rawValue: message.battleId,
                error,
            });
        }
    }

}

export default ConnectingBattleRequestConsumer;
