import {getMeter, type Meter} from "@shared/otel";

/** Границы гистограммы времени входа в битву, мс. */
const CONNECT_BUCKETS_MS = [250, 500, 1000, 2000, 3000, 5000, 10_000, 20_000, 30_000, 60_000];

/** Почему бот бросил вход в битву. */
export type ConnectGiveUpReason =
    | "init_failed" // initBattle отказал: битва заполнена или недоступна
    | "battle_not_found" // matchmaking не знает битву (TASK-36): попытки в неё прекращаются
    | "other_battle" // matchmaking поставил в другую битву
    | "queue_timeout" // битва так и не сформировалась
    | "start_rejected" // engine не принял бота
    | "battle_over" // битва уже завершена
    | "stalled"; // попытка входа зависла: ответа на шаг нет дольше attemptStaleAfter (TASK-50)

export interface BattleConnectObserver {
    invited(): void;

    startSent(): void;

    startRejected(): void;

    joined(durationMs: number): void;

    gaveUp(reason: ConnectGiveUpReason): void;
}

/**
 * Вход ботов в битвы (TASK-17): bot.connect{result} — invited, joined, gave_up (с reason),
 * bot.connect.duration — время до подключения, bot.start{result} — отправленные BattleStart
 * и отказы engine.
 */
export class BattleConnectMetrics implements BattleConnectObserver {
    private readonly connect;
    private readonly start;
    private readonly duration;

    constructor(meter: Meter = getMeter()) {
        this.connect = meter.createCounter("bot.connect", {description: "Вход ботов в битвы"});
        this.start = meter.createCounter("bot.start", {description: "BattleStart ботов"});
        this.duration = meter.createHistogram("bot.connect.duration", {
            description: "Время от приглашения до подключения бота",
            unit: "ms",
            advice: {explicitBucketBoundaries: CONNECT_BUCKETS_MS},
        });
    }

    invited(): void {
        this.connect.add(1, {result: "invited"});
    }

    startSent(): void {
        this.start.add(1, {result: "sent"});
    }

    startRejected(): void {
        this.start.add(1, {result: "rejected"});
    }

    joined(durationMs: number): void {
        this.connect.add(1, {result: "joined"});
        this.duration.record(durationMs);
    }

    gaveUp(reason: ConnectGiveUpReason): void {
        this.connect.add(1, {result: "gave_up", reason});
    }
}

export default BattleConnectMetrics;
