import * as streamingProto from "../../../contracts/proto/streaming";
import JobService from "../../../infrastructure/job/service";
import ProfileService from "../../../infrastructure/profile/service";
import BattleUpdtedUseCaseInterface from "../../../infrastructure/websocket/handlers/battle-updted-use-case-interface";
import BattleEntity from "../../../domain/battle/battle.entity";
import BattleStatusEnum from "../../../domain/battle/enums/battle-status.enum";
import BotBattlesRegistry from "../../battle/bot-battles.registry";
import BotPilot from "../../../domain/battle/services/bot-pilot";

/**
 * Снимок битвы от сервера:
 *  - READY — бот один раз подтверждает старт;
 *  - STARTED — снимок запоминается, по нему пилот выбирает намерения;
 *  - FINISHED / CANCELLED — битва забывается.
 */
export class BattleUpdatedUseCase implements BattleUpdtedUseCaseInterface {
    constructor(
        private readonly profileService: ProfileService,
        private readonly jobService: JobService,
        private readonly websocketSendEventTopic: string,
        private readonly registry: BotBattlesRegistry,
        private readonly pilot: BotPilot,
    ) {
    }

    async execute(battle: BattleEntity): Promise<void> {
        const profile = await this.profileService.fetchProfile();

        if (!battle.includes(profile.id)) {
            return;
        }

        if (battle.isTerminal()) {
            this.registry.remove(battle.id.value);
            this.pilot.forget(battle.id.value);
            return;
        }

        if (battle.is(BattleStatusEnum.Ready)) {
            if (this.registry.markStartRequested(battle.id.value)) {
                const request = streamingProto.BattleRequest.create({
                    start: {battleId: battle.id.value},
                });

                await this.jobService.enqueue(this.websocketSendEventTopic, request);
            }

            return;
        }

        if (battle.is(BattleStatusEnum.Started)) {
            this.registry.update(battle);
        }
    }
}

export default BattleUpdatedUseCase;
