import * as streamingProto from "../../../contracts/proto/streaming";
import ProfileService from "../../../infrastructure/profile/service";
import WebsocketClientService from "../../../infrastructure/websocket/client.service";
import BotBattlesRegistry from "../../battle/bot-battles.registry";
import BotPilot from "../../../domain/battle/services/bot-pilot";
import BattleMoveProtoMapper from "../../../infrastructure/grpc/mappers/battle-move.proto.mapper";

/**
 * Один шаг управления: для каждой идущей битвы выбрать намерение и отправить
 * его напрямую в WebSocket. Через очередь pg-boss намерения не идут —
 * они отправляются раз в 100 мс и устаревают за 100 мс.
 */
export class BattlePilotStepUseCase {
    constructor(
        private readonly profileService: ProfileService,
        private readonly websocketClientService: WebsocketClientService,
        private readonly registry: BotBattlesRegistry,
        private readonly pilot: BotPilot,
    ) {
    }

    async execute(now: Date): Promise<void> {
        const battles = this.registry.battles();

        if (!battles.length || !(await this.websocketClientService.check())) {
            return;
        }

        const profile = await this.profileService.fetchProfile();

        for (const battle of battles) {
            const intent = this.pilot.decide(battle, profile.id, now);

            if (!intent) {
                continue;
            }

            await this.websocketClientService.send(streamingProto.BattleRequest.create({
                move: BattleMoveProtoMapper.toProto(battle.id, intent),
            }));
        }
    }
}

export default BattlePilotStepUseCase;
