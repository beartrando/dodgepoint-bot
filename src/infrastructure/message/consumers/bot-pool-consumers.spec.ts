import ConnectingBattleRequestConsumer from "./connecting-battle-request";
import LeaveBattleRequestConsumer from "./leave-battle-request";
import ConnectToBattleUseCase from "../../../application/use-cases/battle/connect-to-battle";
import LeaveBattleUseCase from "../../../application/use-cases/battle/leave-battle";

jest.mock("@shared/logger", () => ({
    __esModule: true,
    default: {log: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()},
}));

const pool = (size: number) => Array.from({length: size}, () => ({
    execute: jest.fn().mockResolvedValue(undefined),
    invite: jest.fn().mockResolvedValue(true),
}));

describe("пул ботов: bot.connecting-request и bot.leave-request", () => {
    it("slot сажает в битву своего бота", async () => {
        const bots = pool(10);
        const consumer = new ConnectingBattleRequestConsumer(bots as unknown as ConnectToBattleUseCase[]);

        // одна пачка Kafka на 10 slot'ов
        await consumer.execute("t", 0, Array.from({length: 10}, (_, slot) => ({battleId: "b1", slot})));

        bots.forEach(bot => {
            expect(bot.invite).toHaveBeenCalledTimes(1);
            expect(bot.invite.mock.calls[0][0].value).toBe("b1");
        });
    });

    it("slot больше пула — по кругу; без slot — бот 0", async () => {
        const bots = pool(3);
        const consumer = new ConnectingBattleRequestConsumer(bots as unknown as ConnectToBattleUseCase[]);

        await consumer.execute("t", 0, [{battleId: "b1", slot: 4}, {battleId: "b2"}]);

        expect(bots[1].invite).toHaveBeenCalledTimes(1);
        expect(bots[0].invite.mock.calls[0][0].value).toBe("b2");
        expect(bots[2].invite).not.toHaveBeenCalled();
    });

    it("TASK-2: занятые боты пропускаются — идёт следующий свободный", async () => {
        const bots = pool(30);
        bots.slice(0, 10).forEach(bot => bot.invite.mockResolvedValue(false)); // первые 10 в другой битве
        const free = bots.slice(10);
        free.forEach(bot => bot.invite.mockResolvedValueOnce(true).mockResolvedValue(false));
        const consumer = new ConnectingBattleRequestConsumer(bots as unknown as ConnectToBattleUseCase[]);

        await consumer.execute("t", 0, Array.from({length: 10}, (_, slot) => ({battleId: "b2", slot})));

        const accepted = await Promise.all(free.map(async bot => (await bot.invite.mock.results[0]?.value) === true));
        expect(accepted.filter(Boolean)).toHaveLength(10);
    });

    it("команда выйти уходит всем ботам пула", async () => {
        const bots = pool(10);
        const consumer = new LeaveBattleRequestConsumer(bots as unknown as LeaveBattleUseCase[]);

        await consumer.execute("t", 0, [{battleId: "b1"}]);

        bots.forEach(bot => {
            expect(bot.execute.mock.calls[0][0].value).toBe("b1");
            expect(bot.execute.mock.calls[0][1]).toBeUndefined();
        });
    });

    it("пачка: битое сообщение не мешает остальным", async () => {
        const bots = pool(2);
        const consumer = new LeaveBattleRequestConsumer(bots as unknown as LeaveBattleUseCase[]);

        await consumer.execute("t", 0, [{battleId: ""}, {battleId: "bad id"}, {battleId: "b2"}]);

        bots.forEach(bot => {
            expect(bot.execute.mock.calls.map(c => c[0].value)).toContain("b2");
        });
    });
});
