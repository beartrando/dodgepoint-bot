import BattleDepartureUseCase from "./battle-departure";
import LeaveBattleUseCase from "./leave-battle";
import BotBattlesRegistry from "../../battle/bot-battles.registry";
import BattleEntity from "../../../domain/battle/battle.entity";
import BattleId from "../../../domain/battle/value-objects/battle-id.vo";
import BattleStatus from "../../../domain/battle/value-objects/battle-status.vo";
import BattleStatusEnum from "../../../domain/battle/enums/battle-status.enum";
import ParticipantStateEnum from "../../../domain/battle/enums/participant-state.enum";
import ProfileId from "../../../domain/profile/value-objects/profile-id.vo";
import Vec2 from "../../../domain/common/value-objects/vec2.vo";

jest.mock("@shared/logger", () => ({
    __esModule: true,
    default: {log: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()},
}));

const CONFIG = {threshold: 15, battleSize: 20};

const battleWith = (active: number, left = 0): BattleEntity => BattleEntity.create({
    id: new BattleId("b1"),
    status: new BattleStatus(BattleStatusEnum.Started),
    playerIds: [new ProfileId("bot")],
    participants: [
        ...Array.from({length: active}, (_, i) => ({id: new ProfileId(`p${i}`), state: ParticipantStateEnum.Active, position: new Vec2(0, 0)})),
        ...Array.from({length: left}, (_, i) => ({id: new ProfileId(`l${i}`), state: ParticipantStateEnum.Left, position: new Vec2(0, 0)})),
    ],
});

describe("BattleDepartureUseCase (TASK-21)", () => {
    const setup = (random: number, battle: BattleEntity) => {
        const registry = new BotBattlesRegistry();
        registry.update(battle);
        const leave = {execute: jest.fn().mockResolvedValue(undefined)};
        const useCase = new BattleDepartureUseCase(registry, leave as unknown as LeaveBattleUseCase, {next: () => random}, CONFIG);

        return {leave, useCase};
    };

    it.each([
        [14, 0],
        [15, 0.2],
        [16, 0.25],
        [17, 1 / 3],
        [18, 0.5],
        [19, 1],
        [20, 1],
        [25, 1],
    ])("вероятность ухода при %i участниках — %p (100/(20 − N) %%)", (participants, expected) => {
        expect(BattleDepartureUseCase.probability(participants, CONFIG)).toBeCloseTo(expected);
    });

    it("меньше 15 участников — бот остаётся при любой случайности", async () => {
        const {leave, useCase} = setup(0, battleWith(14));

        expect(await useCase.execute()).toBe(0);
        expect(leave.execute).not.toHaveBeenCalled();
    });

    it("15 участников: случайность ниже 20 % — уходит, выше — остаётся", async () => {
        const stays = setup(0.2, battleWith(15));
        const goes = setup(0.19, battleWith(15));

        await stays.useCase.execute();
        await goes.useCase.execute();

        expect(stays.leave.execute).not.toHaveBeenCalled();
        expect(goes.leave.execute).toHaveBeenCalledWith(new BattleId("b1"));
    });

    it("вышедшие и выбывшие не считаются участниками", async () => {
        const {leave, useCase} = setup(0, battleWith(14, 5));

        await useCase.execute();

        expect(leave.execute).not.toHaveBeenCalled();
    });
});
