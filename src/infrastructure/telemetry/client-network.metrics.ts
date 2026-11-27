import {getMeter, type Attributes, type Meter} from "@shared/otel";
import PacketSequenceTracker from "./packet-sequence.tracker";

/** Границы гистограмм RTT, мс (как у телеметрии клиентов в streaming). */
const RTT_BUCKETS_MS = [10, 20, 35, 50, 75, 100, 150, 200, 300, 500, 750, 1000, 2000, 5000];
/** Границы гистограммы интервалов между снимками, мс. */
const INTERVAL_BUCKETS_MS = [10, 25, 40, 50, 60, 75, 100, 150, 200, 300, 500, 1000];

const ATTRIBUTES: Attributes = {platform: "bot"};

/**
 * Сетевая телеметрия бота как клиента streaming. Имена метрик `client.*`
 * совпадают с телеметрией front (её публикует streaming под своим job) —
 * бот идёт тем же путём, но без мобильной сети, и служит эталоном.
 */
export class ClientNetworkMetrics {
    private readonly snapshots = new PacketSequenceTracker();

    private readonly rtt;
    private readonly snapshotInterval;
    private readonly pingsSent;
    private readonly pongsReceived;
    private readonly snapshotsReceived;
    private readonly snapshotsMissed;
    private readonly snapshotsStale;
    private readonly movesSent;
    private readonly movesDropped;
    private readonly connectionsLost;

    constructor(meter: Meter = getMeter()) {
        this.rtt = meter.createHistogram("client.rtt", {
            description: "RTT ping → pong, измеренный клиентом",
            unit: "ms",
            advice: {explicitBucketBoundaries: RTT_BUCKETS_MS},
        });
        this.snapshotInterval = meter.createHistogram("client.snapshot.interval", {
            description: "Интервал между снимками идущей битвы на клиенте",
            unit: "ms",
            advice: {explicitBucketBoundaries: INTERVAL_BUCKETS_MS},
        });
        this.pingsSent = meter.createCounter("client.ping.sent", {description: "Отправленные ping"});
        this.pongsReceived = meter.createCounter("client.pong.received", {description: "Полученные pong"});
        this.snapshotsReceived = meter.createCounter("client.snapshot.received", {description: "Полученные снимки идущей битвы"});
        this.snapshotsMissed = meter.createCounter("client.snapshot.missed", {description: "Пропущенные снимки (разрывы в tick)"});
        this.snapshotsStale = meter.createCounter("client.snapshot.stale", {description: "Снимки с tick не новее уже полученного"});
        this.movesSent = meter.createCounter("client.move.sent", {description: "Отправленные управляющие пакеты"});
        this.movesDropped = meter.createCounter("client.move.dropped", {description: "Управляющие пакеты, не отправленные из-за отсутствия соединения"});
        this.connectionsLost = meter.createCounter("client.connection.lost", {description: "Потери соединения"});

        // Счётчики редких событий создаются сразу: без потерь ряд должен быть 0, а не отсутствовать.
        for (const counter of [this.snapshotsMissed, this.snapshotsStale, this.movesDropped, this.connectionsLost]) {
            counter.add(0, ATTRIBUTES);
        }
    }

    pingSent(): void {
        this.pingsSent.add(1, ATTRIBUTES);
    }

    /** pong с timestamp исходного ping. */
    pongReceived(sentAt: Date | undefined, nowMs = Date.now()): void {
        this.pongsReceived.add(1, ATTRIBUTES);

        if (sentAt) {
            this.rtt.record(Math.max(0, nowMs - sentAt.getTime()), ATTRIBUTES);
        }
    }

    snapshot(battleId: string, tick: number, nowMs = Date.now()): void {
        // tick = 0 — снимок не с шага симуляции: в последовательность не входит.
        if (!tick) {
            return;
        }

        this.snapshotsReceived.add(1, ATTRIBUTES);

        const observation = this.snapshots.observe(battleId, tick, nowMs);

        if (observation.missed) {
            this.snapshotsMissed.add(observation.missed, ATTRIBUTES);
        }

        if (observation.reset) {
            this.snapshotsStale.add(1, ATTRIBUTES);
        }

        if (observation.intervalMs !== null) {
            this.snapshotInterval.record(observation.intervalMs, ATTRIBUTES);
        }
    }

    moveSent(): void {
        this.movesSent.add(1, ATTRIBUTES);
    }

    moveDropped(): void {
        this.movesDropped.add(1, ATTRIBUTES);
    }

    connectionLost(): void {
        this.connectionsLost.add(1, ATTRIBUTES);
    }
}

export default ClientNetworkMetrics;
