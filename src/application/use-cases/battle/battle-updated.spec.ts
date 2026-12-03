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
import JobService from "../../../infrastructure/job/service";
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

describe("BattleUpdatedUseCase: возврат выбывшего бота", () => {
    let scheduled: Array<{callback: () => void; delayMs: number}>;
    let connect: jest.Mocked<ConnectToBattleUseCase>;
    let useCase: BattleUpdatedUseCase;

    beforeEach(() => {
        scheduled = [];
        connect = {execute: jest.fn(), forget: jest.fn()} as unknown as jest.Mocked<ConnectToBattleUseCase>;
        useCase = new BattleUpdatedUseCase(
            {fetchProfile: jest.fn().mockResolvedValue({id: ME})} as unknown as ProfileService,
            {enqueue: jest.fn()} as unknown as JobService,
            "ws.send",
            new BotBattlesRegistry(),
            new BotPilot({next: () => 0.5}, botPilotConfig),
            connect,
            3,
            (callback, delayMs) => scheduled.push({callback, delayMs}),
        );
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
});

describe("BattleUpdatedUseCase: бот уходит, оставшись один", () => {
    const OTHER_BOT = new ProfileId("other-bot");

    const battle = (participants: Array<[ProfileId, ParticipantStateEnum]>): BattleEntity => BattleEntity.create({
        id: BATTLE_ID,
        status: new BattleStatus(BattleStatusEnum.Started),
        playerIds: participants.map(([id]) => id),
        mapWidth: 2000,
        mapHeight: 2000,
        participants: participants.map(([id, state]) => ({id, state, position: new Vec2(100, 100)})),
    });

    let scheduled: Array<{callback: () => void; delayMs: number}>;
    let enqueue: jest.Mock;
    let connect: jest.Mocked<ConnectToBattleUseCase>;
    let registry: BotBattlesRegistry;
    let useCase: BattleUpdatedUseCase;

    const leaveRequests = () => enqueue.mock.calls.filter(([, request]) => request.leave);

    beforeEach(() => {
        scheduled = [];
        enqueue = jest.fn();
        connect = {execute: jest.fn(), forget: jest.fn()} as unknown as jest.Mocked<ConnectToBattleUseCase>;
        registry = new BotBattlesRegistry();
        useCase = new BattleUpdatedUseCase(
            {fetchProfile: jest.fn().mockResolvedValue({id: ME})} as unknown as ProfileService,
            {enqueue} as unknown as JobService,
            "ws.send",
            registry,
            new BotPilot({next: () => 0.5}, botPilotConfig),
            connect,
            3,
            (callback, delayMs) => scheduled.push({callback, delayMs}),
        );
    });

    it("уходит, если остальные участники вышли или выбыли", async () => {
        await useCase.execute(battle([
            [ME, ParticipantStateEnum.Active],
            [PLAYER, ParticipantStateEnum.Left],
            [OTHER_BOT, ParticipantStateEnum.Eliminated],
        ]));

        expect(leaveRequests()).toEqual([["ws.send", expect.objectContaining({leave: {battleId: BATTLE_ID.value}})]]);
        expect(registry.battles()).toHaveLength(0);
    });

    it("не уходит, пока в снимке только он сам: остальные ещё не подключились", async () => {
        await useCase.execute(battle([[ME, ParticipantStateEnum.Active]]));

        expect(leaveRequests()).toHaveLength(0);
        expect(registry.battles()).toHaveLength(1);
    });

    it("уходит, если принятый игрок так и не подключился (в снимке появился как LEFT)", async () => {
        await useCase.execute(battle([[ME, ParticipantStateEnum.Active]]));
        await useCase.execute(battle([[ME, ParticipantStateEnum.Active], [PLAYER, ParticipantStateEnum.Left]]));

        expect(leaveRequests()).toHaveLength(1);
    });

    it("не уходит, пока в битве есть другой активный участник — бот или игрок", async () => {
        await useCase.execute(battle([[ME, ParticipantStateEnum.Active], [OTHER_BOT, ParticipantStateEnum.Active]]));

        expect(leaveRequests()).toHaveLength(0);
        expect(registry.battles()).toHaveLength(1);
    });

    it("в битве на 3+ участников не уходит, пока активен хоть кто-то, кроме бота", async () => {
        const SECOND_PLAYER = new ProfileId("player-2");

        await useCase.execute(battle([
            [PLAYER, ParticipantStateEnum.Left],
            [ME, ParticipantStateEnum.Active],
            [OTHER_BOT, ParticipantStateEnum.Eliminated],
            [SECOND_PLAYER, ParticipantStateEnum.Active],
        ]));

        expect(leaveRequests()).toHaveLength(0);
        expect(registry.battles()).toHaveLength(1);
    });

    it("запрашивает выход один раз и больше не управляет и не возвращается", async () => {
        const alone = battle([[ME, ParticipantStateEnum.Active], [PLAYER, ParticipantStateEnum.Left]]);

        await useCase.execute(alone);
        await useCase.execute(alone);
        await useCase.execute(battle([[ME, ParticipantStateEnum.Left], [PLAYER, ParticipantStateEnum.Active]]));

        expect(leaveRequests()).toHaveLength(1);
        expect(registry.battles()).toHaveLength(0);
        expect(scheduled).toHaveLength(0);
    });

    it("отменяет запланированный возврат, если остался один", async () => {
        await useCase.execute(battle([[ME, ParticipantStateEnum.Eliminated], [PLAYER, ParticipantStateEnum.Active]]));
        await useCase.execute(battle([[ME, ParticipantStateEnum.Active], [PLAYER, ParticipantStateEnum.Left]]));

        scheduled[0].callback();

        expect(connect.execute).not.toHaveBeenCalled();
        expect(leaveRequests()).toHaveLength(1);
    });
});
