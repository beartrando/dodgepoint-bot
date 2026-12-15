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
import fleetConfig from "../infrastructure/bot/fleet.config";
import FleetReaper from "../infrastructure/bot/fleet-reaper";
import BotFleet from "../application/bot/bot-fleet";
import DbService from "../infrastructure/db/service";
import PrismaBotIdentityRepository from "../infrastructure/db/repositories/prisma-bot-identity.repository";
import ConnectingBattleRequestConsumer from "../infrastructure/message/consumers/connecting-battle-request";
import {ElasticService, MessageLogger} from "@shared/persistent-logger";
import elasticConfig from "../infrastructure/persistent-logger/elastic.config";
import persistentLoggerMessagesConfig from "../infrastructure/persistent-logger/persistent-logger-messages.config";
import buildBot, {Bot, BotWebsocketJob} from "./build-bot";
import BotPoolMetrics from "../infrastructure/telemetry/bot-pool.metrics";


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

    const dbService = new DbService();

    // Боты по требованию (TASK-50): бот поднимается на приглашение, устройство — из базы
    const live = new Map<string, Bot>();
    const fleet = new BotFleet(
        new PrismaBotIdentityRepository(dbService.client),
        identity => {
            const bot = buildBot(identity, {
                httpService,
                jobService,
                messageLogger,
                websocketSendEventTopic: jobConsumersConfig.websocketSendEvent,
            });

            return {
                ...bot,
                start: async () => {
                    live.set(bot.id, bot);
                    await bot.start();
                },
                stop: async () => {
                    live.delete(bot.id);
                    await bot.stop();
                },
            };
        },
        fleetConfig,
    );
    const reaper = new FleetReaper(fleet, fleetConfig.reapInterval);

    // Отправка в WebSocket: общий топик, запрос уходит соединению своего бота
    jobService.registerWorker(
        jobConsumersConfig.websocketSendEvent,
        (job: BotWebsocketJob) => fleet.deliver(job.botId, job.request),
    );

    const connectingBattleRequestConsumer = new ConnectingBattleRequestConsumer(
        fleet,
        new BotPoolMetrics(fleet),
    );

    messageService.addConsumer(
        messageConsumersConfig.botConnectingRequest,
        connectingBattleRequestConsumer.execute.bind(connectingBattleRequestConsumer)
    );

    const healthUseCase = new HealthUseCase(
        () => [...live.values()].map(bot => bot.authService),
        jobService,
        messageService,
        () => [...live.values()].map(bot => bot.websocketClientService),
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
        {
            start: async () => reaper.start(),
            stop: async () => {
                reaper.stop();
                await fleet.stop();
            },
        },
        dbService,
        grpcService,
        jobService,
        messageService,
        elasticService,
    );
}

export default buildApplication;
