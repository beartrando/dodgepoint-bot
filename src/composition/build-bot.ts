import {BotRuntime} from "../application/application";
import AuthService from "../infrastructure/auth/service";
import authConfig from "../infrastructure/auth/auth.config";
import JobService from "../infrastructure/job/service";
import WebsocketClientService from "../infrastructure/websocket/client.service";
import websocketClientConfig from "../infrastructure/websocket/configs/websocket-client.config";
import SendToStreamConsumer from "../infrastructure/job/consumers/send-to-stream.consumer";
import HttpClient from "../infrastructure/http/client";
import WebsocketClient from "../infrastructure/websocket/websocket.client";
import ProfileService from "../infrastructure/profile/service";
import BattleHandler from "../infrastructure/websocket/handlers/battle.handler";
import ClientNetworkMetrics from "../infrastructure/telemetry/client-network.metrics";
import telemetryConfig from "../infrastructure/telemetry/telemetry.config";
import BattleUpdatedUseCase from "../application/use-cases/battle/battle-updated";
import LeaveBattleUseCase from "../application/use-cases/battle/leave-battle";
import BattlePropertiesPollUseCase from "../application/use-cases/battle/battle-properties-poll";
import AnonymousSignInUseCase from "../application/use-cases/auth/anonimous-sign-in";
import DeviceDeviceId from "../domain/device/value-objects/device-device-id.vo";
import FetchProfileUseCase from "../application/use-cases/profile/fetch-profile";
import ConnectToBattleUseCase, {defaultConnectToBattleConfig} from "../application/use-cases/battle/connect-to-battle";
import RefreshTokensUseCase from "../application/use-cases/auth/refresh-tokens";
import BotBattlesRegistry from "../application/battle/bot-battles.registry";
import BotPilot from "../domain/battle/services/bot-pilot";
import {mathRandomSource} from "../domain/battle/services/random-source";
import botPilotConfig from "../domain/battle/config/config";
import BattlePilotStepUseCase from "../application/use-cases/battle/battle-pilot-step";
import PilotTicker from "../infrastructure/battle/pilot-ticker";
import DepartureTicker from "../infrastructure/battle/departure-ticker";
import BattleDepartureUseCase from "../application/use-cases/battle/battle-departure";
import BattleConnectMetrics from "../infrastructure/telemetry/battle-connect.metrics";
import {MessageLogger} from "@shared/persistent-logger";

/** Общее для всех ботов пула. */
export type BotShared = {
    httpService: HttpClient;
    jobService: JobService;
    messageLogger: MessageLogger;
    /** Топик pg-boss отправки в WebSocket; у каждого бота свой (отправка идёт его соединением). */
    websocketSendEventTopic: string;
};

/** Бот пула: свой профиль (устройство), соединение, битвы и цикл управления. */
export type Bot = BotRuntime & {
    slot: number;
    authService: AuthService;
    websocketClientService: WebsocketClientService;
    connectToBattle: ConnectToBattleUseCase;
    leaveBattle: LeaveBattleUseCase;
};

/** Топик отправки в WebSocket бота slot: у бота 0 — прежний, у остальных — с суффиксом. */
export const websocketSendEventTopicFor = (topic: string, slot: number): string =>
    slot === 0 ? topic : `${topic}.${slot}`;

export function buildBot(slot: number, deviceId: string, shared: BotShared): Bot {
    const {httpService, jobService, messageLogger} = shared;
    const websocketSendEventTopic = websocketSendEventTopicFor(shared.websocketSendEventTopic, slot);

    const authService = new AuthService(
        authConfig,
        new AnonymousSignInUseCase(httpService),
        new RefreshTokensUseCase(httpService),
        new DeviceDeviceId(deviceId),
    );
    const profileService = new ProfileService(authService, new FetchProfileUseCase(httpService));

    const registry = new BotBattlesRegistry();
    const pilot = new BotPilot(mathRandomSource, botPilotConfig);

    const connectToBattle = new ConnectToBattleUseCase(
        httpService,
        authService,
        jobService,
        websocketSendEventTopic,
        defaultConnectToBattleConfig,
        messageLogger,
        undefined,
        () => registry.isBusy(),
        Date.now,
        new BattleConnectMetrics(),
    );

    // Свойства битвы, пока бот в ней (как у фронта)
    const propertiesPoll = new BattlePropertiesPollUseCase(
        battleId => connectToBattle.properties(battleId),
        botPilotConfig.propertiesPollInterval,
    );

    // Выход по команде matchmaking (bot.leave-request)
    const leaveBattle = new LeaveBattleUseCase(
        battleId => connectToBattle.leave(battleId),
        registry,
        pilot,
        propertiesPoll,
    );

    const battleUpdated = new BattleUpdatedUseCase(
        profileService,
        registry,
        pilot,
        connectToBattle,
        propertiesPoll,
        botPilotConfig.rejoinDelay,
    );

    const metrics = new ClientNetworkMetrics();
    const battleHandler = new BattleHandler(battleUpdated, connectToBattle, messageLogger, metrics);

    const websocketClientService = new WebsocketClientService(new WebsocketClient(
        authService,
        profileService,
        websocketClientConfig,
        battleHandler,
        metrics,
        telemetryConfig.pingInterval,
    ));

    // Цикл управления: намерения раз в botPilotConfig.intentInterval
    const pilotTicker = new PilotTicker(
        new BattlePilotStepUseCase(profileService, websocketClientService, registry, pilot),
        botPilotConfig.intentInterval,
    );

    // Уход с арены от 15 участников (TASK-21): решение раз в departureInterval со своей фазой
    const departureTicker = new DepartureTicker(
        new BattleDepartureUseCase(registry, leaveBattle, mathRandomSource, {
            threshold: botPilotConfig.departureThreshold,
            battleSize: botPilotConfig.departureBattleSize,
        }),
        botPilotConfig.departureInterval,
        mathRandomSource,
    );

    const sendToStream = new SendToStreamConsumer(websocketClientService);

    jobService.registerWorker(websocketSendEventTopic, sendToStream.execute.bind(sendToStream));

    return {
        slot,
        authService,
        websocketClientService,
        connectToBattle,
        leaveBattle,
        async start() {
            await authService.start();
            await websocketClientService.start();
            pilotTicker.start();
            departureTicker.start();
        },
        async stop() {
            departureTicker.stop();
            pilotTicker.stop();
            await websocketClientService.stop();
            await authService.stop();
        },
    };
}

export default buildBot;
