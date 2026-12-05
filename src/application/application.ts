import logger from "@shared/logger";
import type {ElasticService} from "@shared/persistent-logger";
import GrpcService from "../infrastructure/grpc/service";
import JobService from "../infrastructure/job/service";
import MessageService from "../infrastructure/message/service";

/** Бот пула: аутентификация, WebSocket и цикл управления. */
export interface BotRuntime {
    start(): Promise<void>;

    stop(): Promise<void>;
}

export class Application {
    constructor(
        private readonly bots: BotRuntime[],
        private readonly grpcService: GrpcService,
        private readonly jobService: JobService,
        private readonly messageService: MessageService,
        private readonly elasticService: ElasticService,
    ) {
    }

    async start(): Promise<void> {
        const shutdown = async () => {
            logger.info("🛑 Shutting down...");

            await this.stop();

            process.exit(0);
        };

        process.on("SIGINT", shutdown);
        process.on("SIGTERM", shutdown);


        try {
            await this.messageService.start();
            await this.jobService.start();
            await this.grpcService.start();
            await Promise.all(this.bots.map(bot => bot.start()));

            if (!await this.elasticService.check()) {
                logger.warn(
                    '⚠️ Elasticsearch is unavailable, messages will not be indexed',
                );
            }

            logger.info(
                '🚀 Bot service started',
            );
        } catch (err) {
            logger.error(
                {err},
                '💥 Failed to start Bot service',
            );
            process.exit(1);
        }
    }

    async stop() {
        await Promise.all(this.bots.map(bot => bot.stop()));
        await this.grpcService.stop();
        await this.jobService.stop();
        await this.messageService.stop();
        await this.elasticService.stop();
    }
}

export default Application;
