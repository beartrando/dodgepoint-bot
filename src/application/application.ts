import logger from "@shared/logger";
import type {ElasticService} from "@shared/persistent-logger";
import GrpcService from "../infrastructure/grpc/service";
import JobService from "../infrastructure/job/service";
import MessageService from "../infrastructure/message/service";

/** Часть сервиса со своим запуском и остановкой (боты по требованию, база). */
export interface Runtime {
    start(): Promise<void>;

    stop(): Promise<void>;
}

export class Application {
    constructor(
        /** Боты по требованию (TASK-50): уборка свободных; остановка гасит всех. */
        private readonly bots: Runtime,
        private readonly dbService: Runtime,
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
            await this.dbService.start();
            await this.messageService.start();
            await this.jobService.start();
            await this.grpcService.start();
            await this.bots.start();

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
        await this.messageService.stop();
        await this.bots.stop();
        await this.grpcService.stop();
        await this.jobService.stop();
        await this.dbService.stop();
        await this.elasticService.stop();
    }
}

export default Application;
