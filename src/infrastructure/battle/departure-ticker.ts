import logger from "@shared/logger";
import BattleDepartureUseCase from "../../application/use-cases/battle/battle-departure";
import RandomSource from "../../domain/battle/services/random-source";

/**
 * Цикл решения об уходе (TASK-21): раз в interval секунд, первый шаг — через
 * случайную долю интервала, чтобы боты пула решали в разные моменты.
 */
export class DepartureTicker {
    private timer: NodeJS.Timeout | null = null;
    private running = false;

    constructor(
        private readonly departureUseCase: BattleDepartureUseCase,
        private readonly interval: number,
        private readonly random: RandomSource,
    ) {
        if (!(interval > 0)) {
            throw new Error("Bot departure interval must be positive");
        }
    }

    start(): void {
        if (this.timer) {
            return;
        }

        this.timer = setTimeout(() => {
            this.timer = setInterval(() => void this.step(), this.interval * 1000);
            void this.step();
        }, this.random.next() * this.interval * 1000);
    }

    stop(): void {
        if (this.timer) {
            clearTimeout(this.timer);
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
            await this.departureUseCase.execute();
        } catch (err) {
            logger.error({err}, "bot departure step failed");
        } finally {
            this.running = false;
        }
    }
}

export default DepartureTicker;
