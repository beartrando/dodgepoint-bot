import logger from "@shared/logger";
import BattlePilotStepUseCase from "../../application/use-cases/battle/battle-pilot-step";

/** Цикл управления ботом: шаг пилота раз в interval секунд, шаги не перекрываются. */
export class PilotTicker {
    private timer: NodeJS.Timeout | null = null;
    private running = false;

    constructor(
        private readonly stepUseCase: BattlePilotStepUseCase,
        private readonly interval: number,
    ) {
        if (!(interval > 0)) {
            throw new Error("Bot intent interval must be positive");
        }
    }

    start(): void {
        if (this.timer) {
            return;
        }

        this.timer = setInterval(() => void this.step(), this.interval * 1000);
    }

    stop(): void {
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
    }

    private async step(): Promise<void> {
        if (this.running) {
            return;
        }

        this.running = true;

        try {
            await this.stepUseCase.execute(new Date());
        } catch (err) {
            logger.error({err}, "bot pilot step failed");
        } finally {
            this.running = false;
        }
    }
}

export default PilotTicker;
