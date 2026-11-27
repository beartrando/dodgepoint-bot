import BattleEntity from "../../domain/battle/battle.entity";

/**
 * Битвы, в которых участвует бот: последний снимок каждой идущей битвы,
 * битвы, для которых уже отправлено подтверждение старта, и битвы,
 * в которые выбывший бот уже собирается вернуться.
 */
export class BotBattlesRegistry {
    private readonly active = new Map<string, BattleEntity>();
    private readonly startRequested = new Set<string>();
    private readonly rejoinScheduled = new Set<string>();

    update(battle: BattleEntity): void {
        this.active.set(battle.id.value, battle);
    }

    remove(battleId: string): void {
        this.active.delete(battleId);
        this.startRequested.delete(battleId);
        this.rejoinScheduled.delete(battleId);
    }

    /** true — возврат в битву ещё не запланирован (и теперь отмечен запланированным). */
    markRejoinScheduled(battleId: string): boolean {
        if (this.rejoinScheduled.has(battleId)) {
            return false;
        }

        this.rejoinScheduled.add(battleId);

        return true;
    }

    /** Запланированный возврат выполнен — при следующем выбывании можно планировать снова. */
    clearRejoin(battleId: string): void {
        this.rejoinScheduled.delete(battleId);
    }

    isRejoinScheduled(battleId: string): boolean {
        return this.rejoinScheduled.has(battleId);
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
