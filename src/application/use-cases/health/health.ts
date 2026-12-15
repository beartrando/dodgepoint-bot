import * as healthProto from "../../../contracts/proto/common/health";
import MessageService from "../../../infrastructure/message/service";
import JobService from "../../../infrastructure/job/service";
import appConfig from "../../../infrastructure/app/app.config";
import WebsocketClientService from "../../../infrastructure/websocket/client.service";
import AuthService from "../../../infrastructure/auth/service";

export class HealthUseCase {
    constructor(
        /** Аутентификация и WebSocket — по каждому поднятому боту (TASK-50; в простое их нет). */
        private readonly authServices: () => AuthService[],
        private readonly jobService: JobService,
        private readonly messageService: MessageService,
        private readonly websocketClientServices: () => WebsocketClientService[],
    ) {
    }

    async execute(): Promise<healthProto.HealthReport> {
        const [authOk, jobServiceOk, messageServiceOk, websocketClientServiceOk,] = await Promise.all([
            this.allOk(this.authServices()),
            this.jobService.check(),
            this.messageService.check(),
            this.allOk(this.websocketClientServices()),
        ]);


        const components = {
            auth: authOk,
            job: jobServiceOk,
            message: messageServiceOk,
            websocketClient: websocketClientServiceOk,
        };

        return {
            service: appConfig.appName,
            status: this.toHealthStatus(
                Object.values(components).every(Boolean),
            ),
            components: Object.fromEntries(
                Object.entries(components).map(([name, ok]) => [
                    name,
                    this.toHealthStatus(ok),
                ]),
            ),
            timestamp: new Date(),
        };
    }

    private async allOk(services: Array<{ check(): Promise<boolean> }>): Promise<boolean> {
        return (await Promise.all(services.map(service => service.check()))).every(Boolean);
    }

    private toHealthStatus(ok: boolean): healthProto.HealthStatus {
        return ok
            ? healthProto.HealthStatus.HEALTH_STATUS_OK
            : healthProto.HealthStatus.HEALTH_STATUS_FAIL;
    }
}

export default HealthUseCase;
