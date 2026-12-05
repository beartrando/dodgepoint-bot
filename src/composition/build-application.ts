import Application from "../application/application";

import GrpcService from "../infrastructure/grpc/service";

import AuthService from "../infrastructure/auth/service";
import authConfig from "../infrastructure/auth/auth.config";
import JobService from "../infrastructure/job/service";
import jobConfig from "../infrastructure/job/configs/job.config";
import messageConfig from "../infrastructure/message/configs/message.config";
import messageProducersConfig from "../infrastructure/message/configs/producers.config";
import grpcConfig from "../infrastructure/grpc/configs/grpc.config";
import HealthUseCase from "../application/use-cases/health/health";
import websocketClientConfig from "../infrastructure/websocket/configs/websocket-client.config";
import MessageService from "../infrastructure/message/service";
import WebsocketClientService from "../infrastructure/websocket/client.service";
import StatusUseCase from "../application/use-cases/health/status";
import LivezUseCase from "../application/use-cases/health/livez";
import ReadyzUseCase from "../application/use-cases/health/readyz";
import HealthHandler from "../infrastructure/grpc/handlers/health.handler";
import messageConsumersConfig from "../infrastructure/message/configs/consumers.config";
import jobConsumersConfig from "../infrastructure/job/configs/job.consumers.config";
import SendToStreamConsumer from "../infrastructure/job/consumers/send-to-stream.consumer";
import HttpClient from "../infrastructure/http/client";
import httpClientConfig from "../infrastructure/http/configs/http.client.config";
import WebsocketClient from "../infrastructure/websocket/websocket.client";
import ProfileService from "../infrastructure/profile/service";
import BattleHandler from "../infrastructure/websocket/handlers/battle.handler";
import ClientNetworkMetrics from "../infrastructure/telemetry/client-network.metrics";
import telemetryConfig from "../infrastructure/telemetry/telemetry.config";
import BattleUpdatedUseCase from "../application/use-cases/battle/battle-updated";
import LeaveBattleUseCase from "../application/use-cases/battle/leave-battle";
import HumanlessLeaveUseCase from "../application/use-cases/battle/humanless-leave";
import AnonymousSignInUseCase from "../application/use-cases/auth/anonimous-sign-in";
import DeviceDeviceId from "../domain/device/value-objects/device-device-id.vo";
import domainBattleConfig from "../domain/device/config/config";
import FetchProfileUseCase from "../application/use-cases/profile/fetch-profile";
import ConnectToBattleUseCase, {defaultConnectToBattleConfig} from "../application/use-cases/battle/connect-to-battle";
import ConnectingBattleRequestConsumer from "../infrastructure/message/consumers/connecting-battle-request";
import RefreshTokensUseCase from "../application/use-cases/auth/refresh-tokens";
import BotBattlesRegistry from "../application/battle/bot-battles.registry";
import BotPilot from "../domain/battle/services/bot-pilot";
import {mathRandomSource} from "../domain/battle/services/random-source";
import botPilotConfig from "../domain/battle/config/config";
import BattlePilotStepUseCase from "../application/use-cases/battle/battle-pilot-step";
import PilotTicker from "../infrastructure/battle/pilot-ticker";
import {ElasticService, MessageLogger} from "@shared/persistent-logger";
import elasticConfig from "../infrastructure/persistent-logger/elastic.config";
import persistentLoggerMessagesConfig from "../infrastructure/persistent-logger/persistent-logger-messages.config";


function buildApplication() {

    // Elasticsearch: транспортные сообщения (in/out)
    const elasticService = new ElasticService(elasticConfig);

    const messageLogger = new MessageLogger(elasticService, persistentLoggerMessagesConfig);

    const httpService = new HttpClient(
        httpClientConfig.host,
        httpClientConfig.port,
    );

    const deviceId = new DeviceDeviceId(domainBattleConfig.deviceId);
    const anonimousSignInUseCase = new AnonymousSignInUseCase(httpService);
    const refreshTokensUseCase = new RefreshTokensUseCase(httpService);

    const authService = new AuthService(authConfig, anonimousSignInUseCase, refreshTokensUseCase, deviceId);
    const fetchProfileUseCase = new FetchProfileUseCase(httpService);
    const profileService = new ProfileService(authService, fetchProfileUseCase);

    const jobService = new JobService(
        jobConfig,
        messageConfig,
        messageProducersConfig,
    );

    const messageService = new MessageService(
        messageConfig,
    );

    const botBattlesRegistry = new BotBattlesRegistry();
    const botPilot = new BotPilot(mathRandomSource, botPilotConfig);

    const connectToBattleUseCase = new ConnectToBattleUseCase(
        httpService,
        authService,
        jobService,
        jobConsumersConfig.websocketSendEvent,
        defaultConnectToBattleConfig,
        messageLogger,
    );

    const leaveBattleUseCase = new LeaveBattleUseCase(
        jobService,
        jobConsumersConfig.websocketSendEvent,
        botBattlesRegistry,
        botPilot,
    );

    const humanlessLeaveUseCase = new HumanlessLeaveUseCase(
        battleId => connectToBattleUseCase.properties(battleId),
        battleId => leaveBattleUseCase.execute(battleId),
        {
            pollInterval: botPilotConfig.propertiesPollInterval,
            leaveDelay: botPilotConfig.humanlessLeaveDelay,
        },
    );

    const battleUpdatedUseCase = new BattleUpdatedUseCase(
        profileService,
        botBattlesRegistry,
        botPilot,
        connectToBattleUseCase,
        humanlessLeaveUseCase,
        botPilotConfig.rejoinDelay,
    );
    const clientNetworkMetrics = new ClientNetworkMetrics();
    const battleHandler = new BattleHandler(battleUpdatedUseCase, connectToBattleUseCase, messageLogger, clientNetworkMetrics);

    const websocketClient = new WebsocketClient(
        authService,
        profileService,
        websocketClientConfig,
        battleHandler,
        clientNetworkMetrics,
        telemetryConfig.pingInterval,
    );

    const websocketClientService = new WebsocketClientService(websocketClient);

    // Цикл управления: намерения раз в botPilotConfig.intentInterval
    const pilotTicker = new PilotTicker(
        new BattlePilotStepUseCase(profileService, websocketClientService, botBattlesRegistry, botPilot),
        botPilotConfig.intentInterval,
    );

    const connectingBattleRequestConsumer = new ConnectingBattleRequestConsumer(connectToBattleUseCase);

    const sendToStreamConsumer = new SendToStreamConsumer(websocketClientService);

    jobService.registerWorker(
        jobConsumersConfig.websocketSendEvent,
        sendToStreamConsumer.execute.bind(sendToStreamConsumer)
    );

    const healthUseCase = new HealthUseCase(
        authService,
        jobService,
        messageService,
        websocketClientService,
    );

    messageService.addConsumer(
        messageConsumersConfig.botConnectingRequest,
        connectingBattleRequestConsumer.execute.bind(connectingBattleRequestConsumer)
    );

    const statusUseCase = new StatusUseCase();
    const livezUseCase = new LivezUseCase();
    const readyzUseCase = new ReadyzUseCase();

    const healthHandler = new HealthHandler(
        healthUseCase,
        statusUseCase,
        livezUseCase,
        readyzUseCase,
    );

    const grpcService = new GrpcService(
        grpcConfig.port,
        healthHandler,
    );

    return new Application(
        authService,
        grpcService,
        jobService,
        messageService,
        websocketClientService,
        elasticService,
        pilotTicker,
    );
}

export default buildApplication;
