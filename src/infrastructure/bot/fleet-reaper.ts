import logger from "@shared/logger";

/** Периодическая уборка ботов (TASK-50): гасит свободных и продлевает аренду. */
export class FleetReaper {
    private timer: NodeJS.Timeout | null = null;
    private running = false;

    constructor(
        private readonly fleet: { reap(): Promise<void> },
        /** Период, с. */
        private readonly interval: number,
    ) {
    }

    start(): void {
        this.timer ??= setInterval(() => void this.tick(), this.interval * 1000);
    }

    stop(): void {
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
    }

    private async tick(): Promise<void> {
        if (this.running) {
            return;
        }

        this.running = true;

        try {
            await this.fleet.reap();
        } catch (err) {
            logger.error({err}, "bot fleet reap failed");
        } finally {
            this.running = false;
        }
    }
}

export default FleetReaper;
