import UseCaseInterface from "../interfaces/use-case.interface";
import BattleId from "../../../domain/battle/value-objects/battle-id.vo";
import ConnectToBattleUseCase from "../../../application/use-cases/battle/connect-to-battle";
import logger from "@shared/logger";
import type {PoolInviteObserver} from "../../telemetry/bot-pool.metrics";

/**
 * Сообщение bot.connecting-request: matchmaking зовёт ботов в созданную битву
 * (DODGEPOINT-14), по одному сообщению на slot. Без slot — бот 0.
 */
export type BotConnectingRequest = { battleId: string; slot?: number };

/**
 * Позвать в битву одного свободного бота пула: перебор начинается с slot % размер пула,
 * занятые пропускаются (TASK-2). Бот одновременно в одной битве (DODGEPOINT-39);
 * свободных нет — приглашение пропадает.
 */
export class ConnectingBattleRequestConsumer implements UseCaseInterface<BotConnectingRequest> {
    constructor(
        /** Вход в битву по каждому боту пула, индекс — slot. */
        private readonly connectToBattle: ConnectToBattleUseCase[],
        private readonly metrics?: PoolInviteObserver,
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

            const battleId = new BattleId(message.battleId);
            const size = this.connectToBattle.length;

            for (let i = 0; i < size; i++) {
                if (await this.connectToBattle[(slot + i) % size].invite(battleId)) {
                    this.metrics?.invite(true);
                    return;
                }
            }

            this.metrics?.invite(false);
            logger.warn({battleId: battleId.value, slot}, "no free bot in pool");
        } catch (error) {
            logger.error(`[Kafka] Failed to process message`, {
                rawValue: message?.battleId,
                error,
            });
        }
    }
}

export default ConnectingBattleRequestConsumer;
