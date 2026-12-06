import * as streamingProto from "../../../contracts/proto/streaming";
import ProfileService from "../../../infrastructure/profile/service";
import WebsocketClientService from "../../../infrastructure/websocket/client.service";
import BotBattlesRegistry from "../../battle/bot-battles.registry";
import BotPilot from "../../../domain/battle/services/bot-pilot";
import BattleMoveProtoMapper from "../../../infrastructure/grpc/mappers/battle-move.proto.mapper";

/**
 * Один шаг управления: для каждой идущей битвы выбрать намерение и отправить
 * его напрямую в WebSocket. Через очередь pg-boss намерения не идут —
 * они отправляются раз в 100 мс (срок намерения в engine — 1 с).
 *
 * Пакеты нумеруются в рамках битвы: 1, 2, 3, … (BattleMove.seq), engine
 * возвращает номер последнего принятого в снимке (last_intent_seq). Сигнал
 * остановки бот не шлёт: пока он активен, он всегда в движении, а при
 * выбывании и выходе engine останавливает участника сам.
 */
export class BattlePilotStepUseCase {
    /** Номер последнего отправленного пакета по битве. */
    private readonly seqs = new Map<string, number>();

    constructor(
        private readonly profileService: ProfileService,
        private readonly websocketClientService: WebsocketClientService,
        private readonly registry: BotBattlesRegistry,
        private readonly pilot: BotPilot,
    ) {
    }

    async execute(now: Date): Promise<void> {
        const battles = this.registry.battles();

        for (const battleId of [...this.seqs.keys()]) {
            if (!battles.some(battle => battle.id.value === battleId)) {
                this.seqs.delete(battleId);
            }
        }

        if (!battles.length || !(await this.websocketClientService.check())) {
            return;
        }

        const profile = await this.profileService.fetchProfile();

        for (const battle of battles) {
            const intent = this.pilot.decide(battle, profile.id, now);

            if (!intent) {
                continue;
            }

            const seq = (this.seqs.get(battle.id.value) ?? 0) + 1;

            this.seqs.set(battle.id.value, seq);

            await this.websocketClientService.send(streamingProto.BattleRequest.create({
                move: BattleMoveProtoMapper.toProto(battle.id, intent, seq),
            }));
        }
    }
}

export default BattlePilotStepUseCase;
