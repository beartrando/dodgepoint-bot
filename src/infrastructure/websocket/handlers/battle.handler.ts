import {RawData} from "ws";
import * as streamingProto from "../../../contracts/proto/streaming";
import * as battleProto from "../../../contracts/proto/battle";

import logger from "@shared/logger";
import {type MessageLogger} from "@shared/persistent-logger";
import {LOW_PRIORITY, runWithTraceparent, SpanKind, withSpan} from "@shared/otel";
import WebsocketClientHandlerInterface from "../interfaces/websocket-client-handler.interface";
import BattleProtoMapper from "../../grpc/mappers/battle.proto.mapper";
import BattleUpdtedUseCaseInterface from "./battle-updted-use-case-interface";
import {WS_BATTLE_HANDLER} from "../../persistent-logger/stream-constants";
import ClientNetworkMetrics from "../../telemetry/client-network.metrics";
import type ConnectToBattleUseCase from "../../../application/use-cases/battle/connect-to-battle";

export class BattleHandler implements WebsocketClientHandlerInterface {
    constructor(
        private readonly battleUpdatedUseCaae: BattleUpdtedUseCaseInterface,
        private readonly connectToBattle: Pick<ConnectToBattleUseCase, "startResult" | "map">,
        private readonly messageLogger?: MessageLogger,
        private readonly metrics?: ClientNetworkMetrics,
    ) {
    }

    async handle(data: RawData): Promise<void> {
        const buffer = new Uint8Array(data as ArrayBuffer);
        const message = streamingProto.BattleResponse.decode(buffer);

        if (message.pong) {
            this.metrics?.pongReceived(message.pong.timestamp);
            return;
        }

        if (message.battle) {
            this.metrics?.snapshot(message.battle.id, message.battle.tick);
        }

        return runWithTraceparent(message.traceparent, () =>
            withSpan(
                'ws.battle.response',
                async () => {
                    try {
                        if (message.start) {
                            this.messageLogger?.logIn(WS_BATTLE_HANDLER, message.start);
                            await this.connectToBattle.startResult(message.start.battleId, message.start.accepted);
                            return;
                        }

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

                        const battle = BattleProtoMapper.toDomain(message.battle, this.connectToBattle.map(message.battle.id));
                        await this.battleUpdatedUseCaae.execute(battle);
                    } catch (err) {
                        logger.error("❌ Failed to parse message:", err);
                    }
                },
                {
                    kind: SpanKind.CONSUMER,
                    attributes: {
                        'messaging.system': 'websocket',
                        // Снимки шагов симуляции (20/с на бота) — в трейсы выборочно (DODGEPOINT-31).
                        ...(message.battle && !message.start ? LOW_PRIORITY : {}),
                    },
                },
            ),
        );
    }
}

export default BattleHandler;
