import {RawData} from "ws";
import * as streamingProto from "../../../contracts/proto/streaming";
import * as battleProto from "../../../contracts/proto/battle";

import logger from "@shared/logger";
import {type MessageLogger} from "@shared/persistent-logger";
import {runWithTraceparent, SpanKind, withSpan} from "@shared/otel";
import WebsocketClientHandlerInterface from "../interfaces/websocket-client-handler.interface";
import BattleProtoMapper from "../../grpc/mappers/battle.proto.mapper";
import BattleUpdtedUseCaseInterface from "./battle-updted-use-case-interface";
import {WS_BATTLE_HANDLER} from "../../persistent-logger/stream-constants";

export class BattleHandler implements WebsocketClientHandlerInterface {
    constructor(
        private readonly battleUpdatedUseCaae: BattleUpdtedUseCaseInterface,
        private readonly messageLogger?: MessageLogger,
    ) {
    }

    async handle(data: RawData): Promise<void> {
        const buffer = new Uint8Array(data as ArrayBuffer);
        const message = streamingProto.BattleResponse.decode(buffer);

        return runWithTraceparent(message.traceparent, () =>
            withSpan(
                'ws.battle.response',
                async () => {
                    try {
                        // logger.log("📩 Got response:", message);
                        if (!message.battle) {
                            return;
                        }

                        // Снимки идущей битвы приходят на каждом шаге симуляции — не логируются.
                        if (message.battle.status !== battleProto.BattleStatus.STARTED) {
                            this.messageLogger?.logIn(
                                WS_BATTLE_HANDLER,
                                message.battle,
                            );
                        }

                        const battle = BattleProtoMapper.toDomain(message.battle);
                        await this.battleUpdatedUseCaae.execute(battle);
                    } catch (err) {
                        logger.error("❌ Failed to parse message:", err);
                    }
                },
                {
                    kind: SpanKind.CONSUMER,
                    attributes: {'messaging.system': 'websocket'},
                },
            ),
        );
    }
}

export default BattleHandler;
