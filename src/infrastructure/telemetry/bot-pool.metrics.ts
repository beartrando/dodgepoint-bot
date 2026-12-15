import {getMeter, type Meter} from "@shared/otel";

/** Боты глазами метрик (BotFleet). */
export type PoolState = { size(): number; free(): number };

/** Исход приглашения matchmaking (bot.connecting-request). */
export interface PoolInviteObserver {
    invite(accepted: boolean): void;
}

/**
 * Боты (TASK-45, TASK-50): bot.pool.size — сколько ботов поднято сейчас (в простое 0),
 * bot.pool.free — сколько из них свободно и ждёт приглашения до idleTimeout,
 * bot.pool.invites{result} — приглашения: accepted (бот пошёл) или dropped
 * (ошибка: бот не поднялся — в битве будет меньше ботов).
 */
export class BotPoolMetrics implements PoolInviteObserver {
    private readonly invites;

    constructor(pool: PoolState, meter: Meter = getMeter()) {
        meter.createObservableGauge("bot.pool.size", {description: "Поднятых ботов"})
            .addCallback(result => result.observe(pool.size()));
        meter.createObservableGauge("bot.pool.free", {description: "Свободных поднятых ботов"})
            .addCallback(result => result.observe(pool.free()));
        this.invites = meter.createCounter("bot.pool.invites", {description: "Приглашения ботов в битвы"});
    }

    invite(accepted: boolean): void {
        this.invites.add(1, {result: accepted ? "accepted" : "dropped"});
    }
}

export default BotPoolMetrics;
