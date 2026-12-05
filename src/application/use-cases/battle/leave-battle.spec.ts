import LeaveBattleUseCase from "./leave-battle";
import BotBattlesRegistry from "../../battle/bot-battles.registry";
import BotPilot from "../../../domain/battle/services/bot-pilot";
import BattleId from "../../../domain/battle/value-objects/battle-id.vo";
import JobService from "../../../infrastructure/job/service";
import botPilotConfig from "../../../domain/battle/config/config";

describe("LeaveBattleUseCase", () => {
    it("отправляет leave один раз и отменяет запланированный возврат", async () => {
        const enqueue = jest.fn();
        const registry = new BotBattlesRegistry();
        const useCase = new LeaveBattleUseCase(
            {enqueue} as unknown as JobService,
            "ws.send",
            registry,
            new BotPilot({next: () => 0.5}, botPilotConfig),
        );

        registry.markRejoinScheduled("b1");

        await useCase.execute(new BattleId("b1"));
        await useCase.execute(new BattleId("b1"));

        expect(enqueue).toHaveBeenCalledTimes(1);
        expect(enqueue).toHaveBeenCalledWith("ws.send", expect.objectContaining({leave: {battleId: "b1"}}));
        expect(registry.isLeaveRequested("b1")).toBe(true);
        expect(registry.isRejoinScheduled("b1")).toBe(false);
    });
});
