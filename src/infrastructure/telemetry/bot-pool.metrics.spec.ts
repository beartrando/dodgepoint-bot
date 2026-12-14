import BotPoolMetrics from "./bot-pool.metrics";
import ConnectingBattleRequestConsumer from "../message/consumers/connecting-battle-request";
import ConnectToBattleUseCase from "../../application/use-cases/battle/connect-to-battle";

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

/** TASK-45: свободные боты пула и пропавшие приглашения видны в метриках. */
describe("BotPoolMetrics", () => {
    it("размер пула и число свободных ботов", () => {
        const free = [true, false, true, false, false];
        const pool = free.map((_, i) => ({isFree: () => free[i]}));
        const {meter, gauges} = fakeMeter();

        new BotPoolMetrics(pool, meter as any);

        expect(gauges.get("bot.pool.size")!()).toBe(5);
        expect(gauges.get("bot.pool.free")!()).toBe(2);

        free[1] = true;
        expect(gauges.get("bot.pool.free")!()).toBe(3);
    });

    it("приглашение: пошёл свободный бот — accepted, свободных нет — dropped", async () => {
        const {meter, counters} = fakeMeter();
        const bots = [
            {invite: jest.fn().mockResolvedValueOnce(true).mockResolvedValue(false), isFree: () => false},
            {invite: jest.fn().mockResolvedValue(false), isFree: () => false},
        ];
        const consumer = new ConnectingBattleRequestConsumer(
            bots as unknown as ConnectToBattleUseCase[],
            new BotPoolMetrics(bots, meter as any),
        );

        await consumer.execute("t", 0, [{battleId: "b1", slot: 0}, {battleId: "b1", slot: 1}]);

        expect(counters.get("bot.pool.invites")).toEqual([{result: "accepted"}, {result: "dropped"}]);
    });
});
