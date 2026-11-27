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
        connect = {execute: jest.fn()} as unknown as jest.Mocked<ConnectToBattleUseCase>;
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
