import BotPoolMetrics from "./bot-pool.metrics";
import ConnectingBattleRequestConsumer from "../message/consumers/connecting-battle-request";

jest.mock("@shared/logger", () => ({
    __esModule: true,
    default: {log: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()},
}));

/** Meter в памяти: наблюдаемые gauge и счётчики. */
function fakeMeter() {
    const gauges = new Map<string, () => number>();
    const counters = new Map<string, Array<Record<string, string>>>();

    const meter = {
        createObservableGauge: (name: string) => ({
            addCallback: (callback: (result: {observe(value: number): void}) => void) => {
                gauges.set(name, () => {
                    let observed = NaN;
                    callback({observe: value => void (observed = value)});
                    return observed;
                });
            },
        }),
        createCounter: (name: string) => ({
            add: (_: number, attributes: Record<string, string>) =>
                void counters.set(name, [...(counters.get(name) ?? []), attributes]),
        }),
    };

    return {meter, gauges, counters};
}

/** TASK-50: метрики отражают ботов по требованию. */
describe("BotPoolMetrics", () => {
    it("поднятые и свободные боты — как сейчас у флота", () => {
        let size = 0, free = 0;
        const {meter, gauges} = fakeMeter();

        new BotPoolMetrics({size: () => size, free: () => free}, meter as any);

        expect(gauges.get("bot.pool.size")!()).toBe(0);

        size = 12; free = 2;
        expect(gauges.get("bot.pool.size")!()).toBe(12);
        expect(gauges.get("bot.pool.free")!()).toBe(2);
    });

    it("приглашение: бот пошёл — accepted, ошибка подъёма — dropped", async () => {
        const {meter, counters} = fakeMeter();
        const fleet = {
            invite: jest.fn()
                .mockResolvedValueOnce(true)
                .mockRejectedValueOnce(new Error("auth down")),
        };
        const consumer = new ConnectingBattleRequestConsumer(
            fleet,
            new BotPoolMetrics({size: () => 0, free: () => 0}, meter as any),
        );

        await consumer.execute("t", 0, [{battleId: "b1"}]);
        await consumer.execute("t", 0, [{battleId: "b1"}]);

        expect(counters.get("bot.pool.invites")).toEqual([{result: "accepted"}, {result: "dropped"}]);
    });
});
