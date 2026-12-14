import {getMeter, type Meter} from "@shared/otel";

/** Бот пула глазами метрик: свободен ли он для приглашения. */
export type PoolMember = { isFree(): boolean };

/** Исход приглашения matchmaking (bot.connecting-request). */
export interface PoolInviteObserver {
    invite(accepted: boolean): void;
}

/**
 * Пул ботов (TASK-45): bot.pool.size — сколько ботов в пуле, bot.pool.free — сколько
 * из них свободно для приглашения (не входят в битву, не играют, не ждут возврата),
 * bot.pool.invites{result} — приглашения: accepted (пошёл свободный бот) или dropped
 * (свободных нет — приглашение пропало, в битве будет меньше ботов).
 */
export class BotPoolMetrics implements PoolInviteObserver {
    private readonly invites;

    constructor(pool: PoolMember[], meter: Meter = getMeter()) {
        meter.createObservableGauge("bot.pool.size", {description: "Ботов в пуле"})
            .addCallback(result => result.observe(pool.length));
        meter.createObservableGauge("bot.pool.free", {description: "Свободных ботов пула"})
            .addCallback(result => result.observe(pool.filter(member => member.isFree()).length));
        this.invites = meter.createCounter("bot.pool.invites", {description: "Приглашения ботов в битвы"});
    }

    invite(accepted: boolean): void {
        this.invites.add(1, {result: accepted ? "accepted" : "dropped"});
    }
}

export default BotPoolMetrics;
