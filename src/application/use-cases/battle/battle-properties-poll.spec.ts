import BattlePropertiesPollUseCase from "./battle-properties-poll";
import {BattlePropertiesJson} from "./connect-to-battle";
import BattleId from "../../../domain/battle/value-objects/battle-id.vo";
import * as battleProto from "../../../contracts/proto/battle";

jest.mock("@shared/logger", () => ({
    __esModule: true,
    default: {log: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()},
}));

const B1 = new BattleId("b1");
const started = (...activePlayerIds: string[]): BattlePropertiesJson =>
    ({id: "b1", status: battleProto.BattleStatus.STARTED, activePlayerIds});

function build(response: () => Promise<BattlePropertiesJson | undefined>) {
    let pending: Array<() => void> = [];
    const fetch = jest.fn(response);
    const useCase = new BattlePropertiesPollUseCase(fetch, 1, (callback, delayMs) => {
        expect(delayMs).toBe(1000);
        pending.push(callback);
    });

    /** Один интервал опроса. */
    const tick = async () => {
        const due = pending;
        pending = [];
        due.forEach(callback => callback());
        await new Promise(resolve => setImmediate(resolve));
    };

    return {useCase, fetch, tick, scheduled: () => pending.length};
}

describe("BattlePropertiesPollUseCase", () => {
    it("опрашивает свойства раз в интервал, пока бот в битве; последние доступны", async () => {
        let n = 0;
        const {useCase, fetch, tick} = build(async () => started(`p${++n}`));

        useCase.watch(B1);
        useCase.watch(B1);
        await tick();
        await tick();

        expect(fetch).toHaveBeenCalledTimes(2);
        expect(useCase.latest("b1")?.activePlayerIds).toEqual(["p2"]);
    });

    it("битва завершилась по свойствам — опрос прекращается", async () => {
        const {useCase, tick, scheduled} = build(async () => ({status: battleProto.BattleStatus.FINISHED}));

        useCase.watch(B1);
        await tick();

        expect(useCase.isWatching("b1")).toBe(false);
        expect(scheduled()).toBe(0);
    });

    it("forget (выход, завершение по снимку) — опрос прекращается, ответ в полёте отбрасывается", async () => {
        const {useCase, fetch, tick, scheduled} = build(async () => {
            useCase.forget("b1");
            return started("p1");
        });

        useCase.watch(B1);
        await tick();

        expect(fetch).toHaveBeenCalledTimes(1);
        expect(useCase.latest("b1")).toBeUndefined();
        expect(scheduled()).toBe(0);
    });

    it("ошибка запроса — опрос продолжается", async () => {
        let fail = true;
        const {useCase, fetch, tick} = build(async () => {
            if (fail) {
                fail = false;
                throw new Error("gateway down");
            }
            return started("p1");
        });

        useCase.watch(B1);
        await tick();
        await tick();

        expect(fetch).toHaveBeenCalledTimes(2);
        expect(useCase.latest("b1")?.activePlayerIds).toEqual(["p1"]);
    });
});
