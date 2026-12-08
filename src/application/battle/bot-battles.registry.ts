import BattleEntity from "../../domain/battle/battle.entity";

/**
 * Битвы, в которых участвует бот: последний снимок каждой идущей битвы,
 * битвы, в которые выбывший бот уже собирается вернуться, и битвы, из которых бот ушёл сам.
 */
export class BotBattlesRegistry {
    private readonly active = new Map<string, BattleEntity>();
    private readonly rejoinScheduled = new Set<string>();
    private readonly leaveRequested = new Set<string>();

    update(battle: BattleEntity): void {
        this.active.set(battle.id.value, battle);
    }

    remove(battleId: string): void {
        this.active.delete(battleId);
        this.rejoinScheduled.delete(battleId);
        this.leaveRequested.delete(battleId);
    }

    /**
     * true — выход ещё не запрошен (и теперь отмечен запрошенным). Битва перестаёт
     * быть идущей для пилота, запланированный возврат отменяется.
     */
    markLeaveRequested(battleId: string): boolean {
        if (this.leaveRequested.has(battleId)) {
            return false;
        }

        this.leaveRequested.add(battleId);
        this.active.delete(battleId);
        this.rejoinScheduled.delete(battleId);

        return true;
    }

    /** Бот участвует в битве: она идёт или бот ждёт возврата в неё после выбывания. */
    participates(battleId: string): boolean {
        return this.active.has(battleId) || this.rejoinScheduled.has(battleId);
    }

    isLeaveRequested(battleId: string): boolean {
        return this.leaveRequested.has(battleId);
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

    /**
     * Бот занят (DODGEPOINT-39): играет в битве или ждёт возврата в неё. Бот пула
     * одновременно только в одной битве — занятый на приглашения не откликается.
     */
    isBusy(): boolean {
        return this.active.size > 0 || this.rejoinScheduled.size > 0;
    }

    battles(): BattleEntity[] {
        return [...this.active.values()];
    }
}

export default BotBattlesRegistry;
