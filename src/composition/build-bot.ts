import type {FleetBot} from "../application/bot/bot-fleet";
import type {BotIdentity} from "../application/bot/bot-identity.repository";
import BattleId from "../domain/battle/value-objects/battle-id.vo";
import AuthService from "../infrastructure/auth/service";
import authConfig from "../infrastructure/auth/auth.config";
import JobService from "../infrastructure/job/service";
import WebsocketClientService from "../infrastructure/websocket/client.service";
import websocketClientConfig from "../infrastructure/websocket/configs/websocket-client.config";
import HttpClient from "../infrastructure/http/client";
import WebsocketClient from "../infrastructure/websocket/websocket.client";
import ProfileService from "../infrastructure/profile/service";
import BattleHandler from "../infrastructure/websocket/handlers/battle.handler";
import ClientNetworkMetrics from "../infrastructure/telemetry/client-network.metrics";
import telemetryConfig from "../infrastructure/telemetry/telemetry.config";
import BattleUpdatedUseCase from "../application/use-cases/battle/battle-updated";
import LeaveBattleUseCase from "../application/use-cases/battle/leave-battle";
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

/** Общее для всех ботов. */
export type BotShared = {
    httpService: HttpClient;
    jobService: JobService;
    messageLogger: MessageLogger;
    /**
     * Топик pg-boss отправки в WebSocket — общий (TASK-50): в задаче id бота,
     * воркер отдаёт запрос соединению этого бота (BotFleet.deliver).
     */
    websocketSendEventTopic: string;
};

/** Задача отправки в WebSocket бота. */
export type BotWebsocketJob = { botId: string; request: object };

/** Бот (TASK-50): устройство из базы, свой профиль, соединение, битвы и цикл управления. */
export type Bot = FleetBot & {
    id: string;
    authService: AuthService;
    websocketClientService: WebsocketClientService;
    connectToBattle: ConnectToBattleUseCase;
    leaveBattle: LeaveBattleUseCase;
};

export function buildBot(identity: BotIdentity, shared: BotShared): Bot {
    const {httpService, jobService, messageLogger, websocketSendEventTopic} = shared;

    const authService = new AuthService(
        authConfig,
        new AnonymousSignInUseCase(httpService),
        new RefreshTokensUseCase(httpService),
        new DeviceDeviceId(identity.id),
    );
    const profileService = new ProfileService(authService, new FetchProfileUseCase(httpService));

    const registry = new BotBattlesRegistry(botPilotConfig.battleStaleAfter);
    const pilot = new BotPilot(mathRandomSource, botPilotConfig);

    const connectToBattle = new ConnectToBattleUseCase(
        httpService,
        authService,
        {enqueue: (topic, request) => jobService.enqueue<BotWebsocketJob>(topic, {botId: identity.id, request})},
        websocketSendEventTopic,
        defaultConnectToBattleConfig,
        messageLogger,
        undefined,
        () => registry.isBusy(),
        Date.now,
        new BattleConnectMetrics(),
    );

    // Выход по своему решению (TASK-21)
    const leaveBattle = new LeaveBattleUseCase(
        battleId => connectToBattle.leave(battleId),
        registry,
        pilot,
    );

    const battleUpdated = new BattleUpdatedUseCase(
        profileService,
        registry,
        pilot,
        connectToBattle,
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

    return {
        id: identity.id,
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
        isFree: () => connectToBattle.isFree(),
        invite: (battleId: BattleId) => connectToBattle.invite(battleId),
        deliver: request => websocketClientService.send(request),
        async profileId() {
            return (await profileService.fetchProfile()).id.value;
        },
    };
}

export default buildBot;
