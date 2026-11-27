const seconds = (name: string, fallback: number): number => {
    const value = Number(process.env[name]);

    return Number.isFinite(value) && value > 0 ? value : fallback;
};

/** Параметры сетевой телеметрии бота. */
export const telemetryConfig = {
    /** Период ping для измерения RTT, с. */
    pingInterval: seconds("BOT_TELEMETRY_PING_INTERVAL", 1),
};

export default telemetryConfig;
