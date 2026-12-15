import UseCaseInterface from "../interfaces/use-case.interface";
import BattleId from "../../../domain/battle/value-objects/battle-id.vo";
import logger from "@shared/logger";
import type {PoolInviteObserver} from "../../telemetry/bot-pool.metrics";

/**
 * Сообщение bot.connecting-request: matchmaking зовёт ботов в созданную битву
 * (DODGEPOINT-14), по одному сообщению на бота. slot больше не нужен (TASK-50):
 * идёт любой свободный бот, а если его нет — поднимается новый.
 */
export type BotConnectingRequest = { battleId: string; slot?: number };

/** Боты по требованию (BotFleet). */
export interface BotInviter {
    invite(battleId: BattleId): Promise<boolean>;
}

/**
 * Позвать в битву одного бота (TASK-50): свободный поднятый, свободный из базы или новый.
 * Приглашение теряется только при ошибке (не поднялся бот, нет базы и т. п.).
 */
export class ConnectingBattleRequestConsumer implements UseCaseInterface<BotConnectingRequest> {
    constructor(
        private readonly fleet: BotInviter,
        private readonly metrics?: PoolInviteObserver,
    ) {
    }

    async execute(topic: string, partition: number, messages: BotConnectingRequest[]): Promise<void> {
        // приглашения пачки — параллельно: подъём бота (вход, WebSocket) занимает время;
        // ошибка одного логируется и не мешает остальным
        await Promise.all(messages.map(message => this.handle(message)));
    }

    private async handle(message: BotConnectingRequest): Promise<void> {
        if (!message?.battleId) {
            return;
        }

        try {
            const accepted = await this.fleet.invite(new BattleId(message.battleId));

            this.metrics?.invite(accepted);

            if (!accepted) {
                logger.warn({battleId: message.battleId}, "bot invite not accepted");
            }
        } catch (error) {
            this.metrics?.invite(false);
            logger.error({battleId: message.battleId, err: error}, "bot invite failed");
        }
    }
}

export default ConnectingBattleRequestConsumer;
