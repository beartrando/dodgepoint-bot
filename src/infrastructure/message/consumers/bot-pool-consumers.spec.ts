import ConnectingBattleRequestConsumer from "./connecting-battle-request";
import LeaveBattleRequestConsumer from "./leave-battle-request";
import ConnectToBattleUseCase from "../../../application/use-cases/battle/connect-to-battle";
import LeaveBattleUseCase from "../../../application/use-cases/battle/leave-battle";

jest.mock("@shared/logger", () => ({
    __esModule: true,
    default: {log: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()},
}));

const pool = (size: number) => Array.from({length: size}, () => ({execute: jest.fn().mockResolvedValue(undefined)}));

describe("пул ботов: bot.connecting-request и bot.leave-request", () => {
    it("slot сажает в битву своего бота", async () => {
        const bots = pool(10);
        const consumer = new ConnectingBattleRequestConsumer(bots as unknown as ConnectToBattleUseCase[]);

        for (let slot = 0; slot < 10; slot++) {
            await consumer.execute("t", 0, {battleId: "b1", slot});
        }

        bots.forEach(bot => {
            expect(bot.execute).toHaveBeenCalledTimes(1);
            expect(bot.execute.mock.calls[0][0].value).toBe("b1");
        });
    });

    it("slot больше пула — по кругу; без slot — бот 0", async () => {
        const bots = pool(3);
        const consumer = new ConnectingBattleRequestConsumer(bots as unknown as ConnectToBattleUseCase[]);

        await consumer.execute("t", 0, {battleId: "b1", slot: 4});
        await consumer.execute("t", 0, {battleId: "b2"});

        expect(bots[1].execute).toHaveBeenCalledTimes(1);
        expect(bots[0].execute.mock.calls[0][0].value).toBe("b2");
        expect(bots[2].execute).not.toHaveBeenCalled();
    });

    it("команда выйти уходит всем ботам пула", async () => {
        const bots = pool(10);
        const consumer = new LeaveBattleRequestConsumer(bots as unknown as LeaveBattleUseCase[]);

        await consumer.execute("t", 0, {battleId: "b1"});

        bots.forEach(bot => expect(bot.execute.mock.calls[0][0].value).toBe("b1"));
    });
});
