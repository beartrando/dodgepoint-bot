import BattlePilotStepUseCase from "./battle-pilot-step";
import BattleIntent from "../../../domain/battle/value-objects/battle-intent.vo";
import Vec2 from "../../../domain/common/value-objects/vec2.vo";

jest.mock("@shared/logger", () => ({
    __esModule: true,
    default: {log: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()},
}));

describe("BattlePilotStepUseCase: нумерация пакетов (DODGEPOINT-18)", () => {
    const battle = (id: string) => ({id: {value: id}}) as any;

    let active: any[];
    let send: jest.Mock;
    let step: BattlePilotStepUseCase;

    const sentSeqs = (battleId: string) => send.mock.calls
        .map(([request]) => request.move)
        .filter(move => move.battleId === battleId)
        .map(move => move.seq);

    beforeEach(() => {
        active = [battle("b1")];
        send = jest.fn();
        step = new BattlePilotStepUseCase(
            {fetchProfile: jest.fn().mockResolvedValue({id: {value: "me"}})} as any,
            {check: jest.fn().mockResolvedValue(true), send} as any,
            {battles: () => active} as any,
            {decide: () => BattleIntent.create(new Vec2(1, 0), 0, false)} as any,
        );
    });

    it("пакеты нумеруются 1, 2, 3, … в рамках битвы, у каждой битвы свой счёт", async () => {
        await step.execute(new Date());
        active.push(battle("b2"));
        await step.execute(new Date());
        await step.execute(new Date());

        expect(sentSeqs("b1")).toEqual([1, 2, 3]);
        expect(sentSeqs("b2")).toEqual([1, 2]);
    });

    it("битва ушла из управления (выбывание) — при возврате счёт начинается заново", async () => {
        await step.execute(new Date());
        await step.execute(new Date());
        active = [];
        await step.execute(new Date());
        active = [battle("b1")];
        await step.execute(new Date());

        expect(sentSeqs("b1")).toEqual([1, 2, 1]);
    });
});
