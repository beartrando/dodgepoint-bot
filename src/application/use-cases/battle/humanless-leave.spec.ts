import HumanlessLeaveUseCase, {HumanlessProperties} from "./humanless-leave";
import BattleId from "../../../domain/battle/value-objects/battle-id.vo";
import * as battleProto from "../../../contracts/proto/battle";

jest.mock("@shared/logger", () => ({
    __esModule: true,
    default: {log: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()},
}));

const B1 = new BattleId("b1");
const STARTED = battleProto.BattleStatus.STARTED;
const BOTS = ["bot-1", "bot-2"];

/** Свойства: кто сейчас в битве; bot-1 и bot-2 — боты. */
const active = (...ids: string[]): HumanlessProperties => ({status: STARTED, activePlayerIds: ids, botIds: BOTS});

function build(responses: Array<HumanlessProperties | undefined | Error>) {
    let clock = 0;
    let pending: Array<() => void> = [];
    const leave = jest.fn(async () => undefined);
    const fetch = jest.fn(async () => {
        const response = responses.length > 1 ? responses.shift() : responses[0];

        if (response instanceof Error) {
            throw response;
        }

        return response;
    });

    const useCase = new HumanlessLeaveUseCase(
        fetch,
        leave,
        {pollInterval: 1, leaveDelay: 60},
        (callback, delayMs) => {
            expect(delayMs).toBe(1000);
            pending.push(callback);
        },
        () => clock,
    );

    /** Прошло seconds секунд: каждый опрос — раз в секунду. */
    const advance = async (seconds: number) => {
        for (let i = 0; i < seconds; i++) {
            clock += 1000;
            const due = pending;
            pending = [];
            due.forEach(callback => callback());
            await new Promise(resolve => setImmediate(resolve));
        }
    };

    /** Подменить ответы с текущего момента. */
    const respond = (...next: Array<HumanlessProperties | undefined | Error>) => {
        responses.splice(0, responses.length, ...next);
    };

    return {useCase, fetch, leave, advance, respond, polls: () => pending.length};
}

describe("HumanlessLeaveUseCase", () => {
    it("последний человек ушёл: бот уходит через 60 с без людей, один раз", async () => {
        const {useCase, leave, advance, respond, polls} = build([active("human", "bot-1")]);

        useCase.watch(B1);
        await advance(1);

        respond(active("bot-1", "bot-2"));
        await advance(1); // первый опрос без людей — начало отсчёта
        await advance(59);
        expect(leave).not.toHaveBeenCalled();

        await advance(1);
        expect(leave).toHaveBeenCalledTimes(1);
        expect(leave).toHaveBeenCalledWith(B1);
        expect(useCase.isWatching("b1")).toBe(false);
        expect(polls()).toBe(0);
    });

    it("человек вернулся до истечения — отсчёт сбрасывается", async () => {
        const {useCase, leave, advance, respond} = build([active("human", "bot-1")]);

        useCase.watch(B1);
        await advance(1);

        respond(active("bot-1"));
        await advance(50);

        respond(active("bot-1", "human-2"));
        await advance(1);

        respond(active("bot-1"));
        await advance(60);
        expect(leave).not.toHaveBeenCalled();

        await advance(1);
        expect(leave).toHaveBeenCalledTimes(1);
    });

    it("людей в битве не было — бот не уходит", async () => {
        const {useCase, leave, advance} = build([active("bot-1", "bot-2")]);

        useCase.watch(B1);
        await advance(120);

        expect(leave).not.toHaveBeenCalled();
        expect(useCase.isWatching("b1")).toBe(true);
    });

    it("пустой список активных (бот выбыл и ждёт возврата) — тоже битва без людей", async () => {
        const {useCase, leave, advance, respond} = build([active("human", "bot-1")]);

        useCase.watch(B1);
        await advance(1);

        respond(active());
        await advance(61);

        expect(leave).toHaveBeenCalledTimes(1);
    });

    it("отсчёт не сбрасывается при повторном watch (возврат выбывшего бота)", async () => {
        const {useCase, leave, advance, respond} = build([active("human", "bot-1")]);

        useCase.watch(B1);
        await advance(1);

        respond(active("bot-2"));
        await advance(30);

        useCase.watch(B1);
        respond(active("bot-1", "bot-2"));
        await advance(31);

        expect(leave).toHaveBeenCalledTimes(1);
    });

    it("ошибки запроса свойств не останавливают наблюдение и не сбрасывают отсчёт", async () => {
        const {useCase, leave, advance, respond} = build([active("human", "bot-1")]);

        useCase.watch(B1);
        await advance(1);

        respond(active("bot-1"));
        await advance(30);

        respond(new Error("network"));
        await advance(10);

        respond(active("bot-1"));
        await advance(21);

        expect(leave).toHaveBeenCalledTimes(1);
    });

    it("битва завершилась — наблюдение прекращается без leave", async () => {
        const {useCase, leave, advance, respond, polls} = build([active("human", "bot-1")]);

        useCase.watch(B1);
        await advance(1);

        respond({status: battleProto.BattleStatus.FINISHED, activePlayerIds: [], botIds: BOTS});
        await advance(1);

        expect(useCase.isWatching("b1")).toBe(false);
        expect(polls()).toBe(0);
        expect(leave).not.toHaveBeenCalled();
    });

    it("forget останавливает опрос", async () => {
        const {useCase, fetch, advance} = build([active("human", "bot-1")]);

        useCase.watch(B1);
        await advance(1);
        useCase.forget("b1");
        await advance(5);

        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("watch одной битвы дважды не запускает второй опрос", async () => {
        const {useCase, fetch, advance} = build([active("human", "bot-1")]);

        useCase.watch(B1);
        useCase.watch(B1);
        await advance(3);

        expect(fetch).toHaveBeenCalledTimes(3);
    });
});
