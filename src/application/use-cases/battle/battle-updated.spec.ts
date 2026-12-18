import BattleUpdatedUseCase from "./battle-updated";
import ConnectToBattleUseCase from "./connect-to-battle";
import BotBattlesRegistry from "../../battle/bot-battles.registry";
import BotPilot from "../../../domain/battle/services/bot-pilot";
import BattleEntity from "../../../domain/battle/battle.entity";
import BattleId from "../../../domain/battle/value-objects/battle-id.vo";
import BattleStatus from "../../../domain/battle/value-objects/battle-status.vo";
import BattleStatusEnum from "../../../domain/battle/enums/battle-status.enum";
import ParticipantStateEnum from "../../../domain/battle/enums/participant-state.enum";
import ProfileId from "../../../domain/profile/value-objects/profile-id.vo";
import Vec2 from "../../../domain/common/value-objects/vec2.vo";
import ProfileService from "../../../infrastructure/profile/service";
import botPilotConfig from "../../../domain/battle/config/config";

const ME = new ProfileId("bot");
const PLAYER = new ProfileId("player");
const BATTLE_ID = new BattleId("b1");

const snapshot = (myState: ParticipantStateEnum, status = BattleStatusEnum.Started): BattleEntity => BattleEntity.create({
    id: BATTLE_ID,
    status: new BattleStatus(status),
    playerIds: [PLAYER, ME],
    mapWidth: 2000,
    mapHeight: 2000,
    participants: [
        {id: PLAYER, state: ParticipantStateEnum.Active, position: new Vec2(100, 100)},
        {id: ME, state: myState, position: new Vec2(500, 500)},
    ],
});

describe("BattleUpdatedUseCase", () => {
    let scheduled: Array<{callback: () => void; delayMs: number}>;
    let connect: jest.Mocked<ConnectToBattleUseCase>;
    let registry: BotBattlesRegistry;
    let useCase: BattleUpdatedUseCase;

    beforeEach(() => {
        scheduled = [];
        connect = {execute: jest.fn(), forget: jest.fn(), ensureMap: jest.fn(), isGone: jest.fn().mockReturnValue(false), isJoining: jest.fn().mockReturnValue(false)} as unknown as jest.Mocked<ConnectToBattleUseCase>;
        registry = new BotBattlesRegistry();
        useCase = new BattleUpdatedUseCase(
            {fetchProfile: jest.fn().mockResolvedValue({id: ME})} as unknown as ProfileService,
            registry,
            new BotPilot({next: () => 0.5}, botPilotConfig),
            connect,
            3,
            (callback, delayMs) => scheduled.push({callback, delayMs}),
        );
    });

    it("TASK-36: битвы нет в matchmaking — снимки зомби-битвы не вызывают возврат, битва забыта", async () => {
        await useCase.execute(snapshot(ParticipantStateEnum.Active));
        expect(registry.participates(BATTLE_ID.value)).toBe(true);

        connect.isGone.mockReturnValue(true);
        await useCase.execute(snapshot(ParticipantStateEnum.Eliminated));
        await useCase.execute(snapshot(ParticipantStateEnum.Eliminated));

        expect(scheduled).toHaveLength(0);
        expect(registry.participates(BATTLE_ID.value)).toBe(false);
        expect(registry.isBusy()).toBe(false);
        expect(connect.forget).toHaveBeenCalledWith(BATTLE_ID.value);
    });

    it("TASK-84: пока вход после выбывания идёт, новые снимки второй возврат не планируют", async () => {
        await useCase.execute(snapshot(ParticipantStateEnum.Eliminated));
        scheduled[0].callback();
        expect(connect.execute).toHaveBeenCalledTimes(1);

        connect.isJoining.mockReturnValue(true);
        await useCase.execute(snapshot(ParticipantStateEnum.Eliminated));
        await useCase.execute(snapshot(ParticipantStateEnum.Eliminated));

        expect(scheduled).toHaveLength(1);
        expect(connect.isJoining).toHaveBeenCalledWith(BATTLE_ID.value);
    });

    it("не возвращается, пока бот активен", async () => {
        await useCase.execute(snapshot(ParticipantStateEnum.Active));

        expect(scheduled).toHaveLength(0);
    });

    it("после выбывания возвращается в ту же арену через rejoinDelay", async () => {
        await useCase.execute(snapshot(ParticipantStateEnum.Eliminated));

        expect(scheduled).toHaveLength(1);
        expect(scheduled[0].delayMs).toBe(3000);
        expect(connect.execute).not.toHaveBeenCalled();

        scheduled[0].callback();

        expect(connect.execute).toHaveBeenCalledWith(BATTLE_ID);
    });

    it("планирует возврат один раз, сколько бы снимков ни пришло за время ожидания", async () => {
        await useCase.execute(snapshot(ParticipantStateEnum.Eliminated));
        await useCase.execute(snapshot(ParticipantStateEnum.Eliminated));
        await useCase.execute(snapshot(ParticipantStateEnum.Eliminated));

        expect(scheduled).toHaveLength(1);
    });

    it("повторяет попытку, если после возврата бот всё ещё выбывший", async () => {
        await useCase.execute(snapshot(ParticipantStateEnum.Eliminated));
        scheduled[0].callback();

        await useCase.execute(snapshot(ParticipantStateEnum.Eliminated));

        expect(scheduled).toHaveLength(2);
    });

    it("не возвращается, если битва завершилась за время ожидания", async () => {
        await useCase.execute(snapshot(ParticipantStateEnum.Eliminated));
        await useCase.execute(snapshot(ParticipantStateEnum.Eliminated, BattleStatusEnum.Finished));

        scheduled[0].callback();

        expect(connect.execute).not.toHaveBeenCalled();
    });

    it("идущая битва: запрашивается карта арены", async () => {
        await useCase.execute(snapshot(ParticipantStateEnum.Active));

        expect(connect.ensureMap).toHaveBeenCalledWith(BATTLE_ID.value);
    });

    it("завершённая битва забывается", async () => {
        await useCase.execute(snapshot(ParticipantStateEnum.Active));
        await useCase.execute(snapshot(ParticipantStateEnum.Active, BattleStatusEnum.Finished));

        expect(registry.battles()).toHaveLength(0);
        expect(registry.isBusy()).toBe(false);
        expect(connect.forget).toHaveBeenCalledWith(BATTLE_ID.value);
    });

    it("битву без людей завершил matchmaking (TASK-32): по FINISHED бот её забывает и не возвращается", async () => {
        await useCase.execute(snapshot(ParticipantStateEnum.Eliminated));
        expect(scheduled).toHaveLength(1);

        await useCase.execute(snapshot(ParticipantStateEnum.Active, BattleStatusEnum.Finished));

        expect(registry.isBusy()).toBe(false);
        expect(connect.forget).toHaveBeenCalledWith(BATTLE_ID.value);
    });

    it("остаться одному в снимке — не повод уходить: битву без людей завершает matchmaking", async () => {
        await useCase.execute(BattleEntity.create({
            id: BATTLE_ID,
            status: new BattleStatus(BattleStatusEnum.Started),
            playerIds: [PLAYER, ME],
            participants: [
                {id: PLAYER, state: ParticipantStateEnum.Left, position: new Vec2(100, 100)},
                {id: ME, state: ParticipantStateEnum.Active, position: new Vec2(500, 500)},
            ],
        }));

        expect(registry.isLeaveRequested(BATTLE_ID.value)).toBe(false);
        expect(registry.battles()).toHaveLength(1);
    });

    it("после выхода снимки битвы игнорируются: не управляет и не возвращается", async () => {
        registry.markLeaveRequested(BATTLE_ID.value);

        await useCase.execute(snapshot(ParticipantStateEnum.Eliminated));

        expect(registry.battles()).toHaveLength(0);
        expect(scheduled).toHaveLength(0);
        expect(connect.ensureMap).not.toHaveBeenCalled();
    });
});
