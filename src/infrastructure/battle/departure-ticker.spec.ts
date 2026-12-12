import DepartureTicker from "./departure-ticker";
import BattleDepartureUseCase from "../../application/use-cases/battle/battle-departure";

jest.mock("@shared/logger", () => ({
    __esModule: true,
    default: {log: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()},
}));

describe("DepartureTicker (TASK-21)", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it("первое решение — через случайную долю интервала, дальше раз в интервал", async () => {
        const departure = {execute: jest.fn().mockResolvedValue(0)};
        const ticker = new DepartureTicker(departure as unknown as BattleDepartureUseCase, 5, {next: () => 0.4});

        ticker.start();

        await jest.advanceTimersByTimeAsync(1_999);
        expect(departure.execute).not.toHaveBeenCalled();

        await jest.advanceTimersByTimeAsync(1);
        expect(departure.execute).toHaveBeenCalledTimes(1);

        await jest.advanceTimersByTimeAsync(5_000);
        expect(departure.execute).toHaveBeenCalledTimes(2);

        ticker.stop();
        await jest.advanceTimersByTimeAsync(20_000);
        expect(departure.execute).toHaveBeenCalledTimes(2);
    });

    it("разные фазы — боты решают в разные моменты", async () => {
        const first = {execute: jest.fn().mockResolvedValue(0)};
        const second = {execute: jest.fn().mockResolvedValue(0)};

        new DepartureTicker(first as unknown as BattleDepartureUseCase, 5, {next: () => 0.1}).start();
        new DepartureTicker(second as unknown as BattleDepartureUseCase, 5, {next: () => 0.7}).start();

        await jest.advanceTimersByTimeAsync(600);
        expect(first.execute).toHaveBeenCalledTimes(1);
        expect(second.execute).not.toHaveBeenCalled();

        await jest.advanceTimersByTimeAsync(3_000);
        expect(second.execute).toHaveBeenCalledTimes(1);
    });
});
