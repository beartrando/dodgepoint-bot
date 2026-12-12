import LeaveBattleUseCase from "./leave-battle";
import BattlePropertiesPollUseCase from "./battle-properties-poll";
import BotBattlesRegistry from "../../battle/bot-battles.registry";
import BotPilot from "../../../domain/battle/services/bot-pilot";
import BattleEntity from "../../../domain/battle/battle.entity";
import BattleId from "../../../domain/battle/value-objects/battle-id.vo";
import BattleStatus from "../../../domain/battle/value-objects/battle-status.vo";
import BattleStatusEnum from "../../../domain/battle/enums/battle-status.enum";
import ProfileId from "../../../domain/profile/value-objects/profile-id.vo";
import botPilotConfig from "../../../domain/battle/config/config";

const B1 = new BattleId("b1");

const started = (): BattleEntity => BattleEntity.create({
    id: B1,
    status: new BattleStatus(BattleStatusEnum.Started),
    playerIds: [new ProfileId("bot")],
    participants: [],
});

describe("LeaveBattleUseCase", () => {
    let enqueue: jest.Mock;
    let registry: BotBattlesRegistry;
    let poll: jest.Mocked<BattlePropertiesPollUseCase>;
    let useCase: LeaveBattleUseCase;

    beforeEach(() => {
        enqueue = jest.fn().mockResolvedValue(undefined);
        registry = new BotBattlesRegistry();
        poll = {forget: jest.fn()} as unknown as jest.Mocked<BattlePropertiesPollUseCase>;
        useCase = new LeaveBattleUseCase(
            enqueue,
            registry,
            new BotPilot({next: () => 0.5}, botPilotConfig),
            poll,
        );
    });

    it("идущая битва: leave один раз, опрос свойств прекращён, битва больше не идёт", async () => {
        registry.update(started());

        await useCase.execute(B1);
        await useCase.execute(B1);

        expect(enqueue).toHaveBeenCalledTimes(1);
        expect(enqueue).toHaveBeenCalledWith("b1");
        expect(poll.forget).toHaveBeenCalledWith("b1");
        expect(registry.isLeaveRequested("b1")).toBe(true);
        expect(registry.battles()).toHaveLength(0);
    });

    it("TASK-19: выход — HTTP battle/leave; ошибка запроса не роняет обработку, бот битву всё равно оставляет", async () => {
        registry.update(started());
        enqueue.mockRejectedValueOnce(new Error("gateway down"));

        await expect(useCase.execute(B1)).resolves.toBeUndefined();

        expect(enqueue).toHaveBeenCalledWith("b1");
        expect(registry.isLeaveRequested("b1")).toBe(true);
    });

    it("бот ждёт возврата после выбывания: leave, возврат отменён", async () => {
        registry.markRejoinScheduled("b1");

        await useCase.execute(B1);

        expect(enqueue).toHaveBeenCalledTimes(1);
        expect(registry.isRejoinScheduled("b1")).toBe(false);
    });

    it("бот в битве не участвует — команда игнорируется", async () => {
        await useCase.execute(B1);

        expect(enqueue).not.toHaveBeenCalled();
        expect(registry.isLeaveRequested("b1")).toBe(false);
    });
});
