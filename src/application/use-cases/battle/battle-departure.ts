import BotBattlesRegistry from "../../battle/bot-battles.registry";
import LeaveBattleUseCase from "./leave-battle";
import RandomSource from "../../../domain/battle/services/random-source";
import ParticipantStateEnum from "../../../domain/battle/enums/participant-state.enum";

export type BattleDepartureConfig = {
    /** С какого числа участников (люди и боты) бот решает, уйти ли. */
    threshold: number;
    /** Размер арены в формуле вероятности ухода 1 / (battleSize − N). */
    battleSize: number;
};

/**
 * Решение бота уйти с арены (TASK-21). Вызывается раз в BOT_DEPARTURE_INTERVAL секунд
 * у каждого бота со своей случайной фазой (DepartureTicker), поэтому решения ботов
 * одной арены не совпадают по времени и уходят они по одному.
 *
 * Участников (активных, люди и боты) N: при N < threshold бот остаётся; иначе уходит
 * с вероятностью 1 / (battleSize − N) — при 15 из 20 это 20 %, при 19 — 100 %.
 * Ушедший бот в эту арену не возвращается (LeaveBattleUseCase).
 */
export class BattleDepartureUseCase {
    constructor(
        private readonly registry: BotBattlesRegistry,
        private readonly leaveBattle: LeaveBattleUseCase,
        private readonly random: RandomSource,
        private readonly config: BattleDepartureConfig,
    ) {
    }

    /** @returns сколько битв бот решил оставить. */
    async execute(): Promise<number> {
        let left = 0;

        for (const battle of this.registry.battles()) {
            const participants = battle.participants.filter(p => p.state === ParticipantStateEnum.Active).length;

            if (!this.decides(participants)) {
                continue;
            }

            await this.leaveBattle.execute(battle.id);
            left++;
        }

        return left;
    }

    /** Вероятность ухода при N участниках. */
    static probability(participants: number, config: BattleDepartureConfig): number {
        if (participants < config.threshold) {
            return 0;
        }

        const free = config.battleSize - participants;

        return free <= 1 ? 1 : 1 / free;
    }

    private decides(participants: number): boolean {
        const probability = BattleDepartureUseCase.probability(participants, this.config);

        return probability > 0 && this.random.next() < probability;
    }
}

export default BattleDepartureUseCase;
