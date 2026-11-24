import BattleEntity from "../../domain/battle/battle.entity";

/**
 * Битвы, в которых участвует бот: последний снимок каждой идущей битвы
 * и битвы, для которых уже отправлено подтверждение старта.
 */
export class BotBattlesRegistry {
    private readonly active = new Map<string, BattleEntity>();
    private readonly startRequested = new Set<string>();

    update(battle: BattleEntity): void {
        this.active.set(battle.id.value, battle);
    }

    remove(battleId: string): void {
        this.active.delete(battleId);
        this.startRequested.delete(battleId);
    }

    battles(): BattleEntity[] {
        return [...this.active.values()];
    }

    /** true — подтверждение старта ещё не отправлялось (и теперь отмечено отправленным). */
    markStartRequested(battleId: string): boolean {
        if (this.startRequested.has(battleId)) {
            return false;
        }

        this.startRequested.add(battleId);

        return true;
    }
}

export default BotBattlesRegistry;
