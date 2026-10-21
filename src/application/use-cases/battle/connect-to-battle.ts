import BattleId from "../../../domain/battle/value-objects/battle-id.vo";
import JobService from "../../../infrastructure/job/service";
import * as streamingProto from "../../../contracts/proto/streaming";
import {getCurrentSpan, type MessageLogger} from "@shared/persistent-logger";
import {WS_BATTLE_HANDLER} from "../../../infrastructure/persistent-logger/stream-constants";
import {extractTrackId} from "@shared/persistent-logger";

export class ConnectToBattleUseCase {
    constructor(
        private readonly jobService: JobService,
        private readonly websocketSendEventTopic: string,
        private readonly messageLogger?: MessageLogger,
    ) {
    }

    async execute(battleId: BattleId): Promise<void> {
        const request = streamingProto.BattleRequest.create({init: {battleId: battleId.value}});

        const currentSpan = getCurrentSpan();
        if (currentSpan) {
            request.spanId = currentSpan.spanId;
            request.parentSpanId = currentSpan.parentSpanId ?? '';
        }

        void this.messageLogger?.logOut(
            WS_BATTLE_HANDLER,
            request,
        );

        this.jobService.enqueue(this.websocketSendEventTopic, request);
    }
}

export default ConnectToBattleUseCase;
