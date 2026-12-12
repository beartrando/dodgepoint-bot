import Application from "../application/application";

import GrpcService from "../infrastructure/grpc/service";

import JobService from "../infrastructure/job/service";
import jobConfig from "../infrastructure/job/configs/job.config";
import messageConfig from "../infrastructure/message/configs/message.config";
import messageProducersConfig from "../infrastructure/message/configs/producers.config";
import grpcConfig from "../infrastructure/grpc/configs/grpc.config";
import HealthUseCase from "../application/use-cases/health/health";
import MessageService from "../infrastructure/message/service";
import StatusUseCase from "../application/use-cases/health/status";
import LivezUseCase from "../application/use-cases/health/livez";
import ReadyzUseCase from "../application/use-cases/health/readyz";
import HealthHandler from "../infrastructure/grpc/handlers/health.handler";
import messageConsumersConfig from "../infrastructure/message/configs/consumers.config";
import jobConsumersConfig from "../infrastructure/job/configs/job.consumers.config";
import HttpClient from "../infrastructure/http/client";
import httpClientConfig from "../infrastructure/http/configs/http.client.config";
import domainBattleConfig from "../domain/device/config/config";
import ConnectingBattleRequestConsumer from "../infrastructure/message/consumers/connecting-battle-request";
import LeaveBattleRequestConsumer from "../infrastructure/message/consumers/leave-battle-request";
import {ElasticService, MessageLogger} from "@shared/persistent-logger";
import elasticConfig from "../infrastructure/persistent-logger/elastic.config";
import persistentLoggerMessagesConfig from "../infrastructure/persistent-logger/persistent-logger-messages.config";
import buildBot from "./build-bot";


function buildApplication() {

    // Elasticsearch: транспортные сообщения (in/out)
    const elasticService = new ElasticService(elasticConfig);

    const messageLogger = new MessageLogger(elasticService, persistentLoggerMessagesConfig);

    const httpService = new HttpClient(
        httpClientConfig.host,
        httpClientConfig.port,
    );

    const jobService = new JobService(
        jobConfig,
        messageConfig,
        messageProducersConfig,
    );

    const messageService = new MessageService(
        messageConfig,
    );

    // Пул ботов (DODGEPOINT-14): у каждого свой профиль, WebSocket и битвы
    const bots = Array.from({length: domainBattleConfig.poolSize}, (_, slot) => buildBot(
        slot,
        domainBattleConfig.deviceIdFor(slot),
        {
            httpService,
            jobService,
            messageLogger,
            websocketSendEventTopic: jobConsumersConfig.websocketSendEvent,
        },
    ));

    const connectingBattleRequestConsumer = new ConnectingBattleRequestConsumer(bots.map(bot => bot.connectToBattle));
    const leaveBattleRequestConsumer = new LeaveBattleRequestConsumer(bots.map(bot => bot.leaveBattle));

    messageService.addConsumer(
        messageConsumersConfig.botConnectingRequest,
        connectingBattleRequestConsumer.execute.bind(connectingBattleRequestConsumer)
    );
    messageService.addConsumer(
        messageConsumersConfig.botLeaveRequest,
        leaveBattleRequestConsumer.execute.bind(leaveBattleRequestConsumer)
    );

    const healthUseCase = new HealthUseCase(
        bots.map(bot => bot.authService),
        jobService,
        messageService,
        bots.map(bot => bot.websocketClientService),
    );

    const healthHandler = new HealthHandler(
        healthUseCase,
        new StatusUseCase(),
        new LivezUseCase(),
        new ReadyzUseCase(messageService),
    );

    const grpcService = new GrpcService(
        grpcConfig.port,
        healthHandler,
    );

    return new Application(
        bots,
        grpcService,
        jobService,
        messageService,
        elasticService,
    );
}

export default buildApplication;
