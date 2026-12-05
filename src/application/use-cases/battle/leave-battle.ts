import * as streamingProto from "../../../contracts/proto/streaming";
import JobService from "../../../infrastructure/job/service";
import BotBattlesRegistry from "../../battle/bot-battles.registry";
import BotPilot from "../../../domain/battle/services/bot-pilot";
import BattleId from "../../../domain/battle/value-objects/battle-id.vo";
import BattlePropertiesPollUseCase from "./battle-properties-poll";

/**
 * Бот выходит из битвы (leave по WebSocket) — по команде matchmaking
 * (bot.leave-request). Выходит, только если участвует в битве (идёт или ждёт
 * возврата после выбывания). Запрос отправляется один раз; после него бот битвой
 * не управляет, свойства не опрашивает и в неё не возвращается.
 */
export class LeaveBattleUseCase {
    constructor(
        private readonly jobService: JobService,
        private readonly websocketSendEventTopic: string,
        private readonly registry: BotBattlesRegistry,
        private readonly pilot: BotPilot,
        private readonly propertiesPoll: BattlePropertiesPollUseCase,
    ) {
    }

    async execute(battleId: BattleId): Promise<void> {
        if (!this.registry.participates(battleId.value) || !this.registry.markLeaveRequested(battleId.value)) {
            return;
        }

        this.pilot.forget(battleId.value);
        this.propertiesPoll.forget(battleId.value);

        const request = streamingProto.BattleRequest.create({
            leave: {battleId: battleId.value},
        });

        await this.jobService.enqueue(this.websocketSendEventTopic, request);
    }
}

export default LeaveBattleUseCase;
