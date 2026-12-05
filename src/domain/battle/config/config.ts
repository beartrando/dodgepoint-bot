const env = (name: string, fallback: number): number => {
    const value = Number(process.env[name] ?? fallback);

    if (!Number.isFinite(value)) {
        throw new Error(`Env ${name} must be a number, got "${process.env[name]}"`);
    }

    return value;
};

/** Поведение бота-участника. Длительности — в секундах, расстояния — в игровых единицах. */
export const botPilotConfig = {
    /** Как часто бот отправляет намерение. Должно быть не больше срока намерения на сервере (0,1 с). */
    intentInterval: env("BOT_INTENT_INTERVAL", 0.1),
    /** Направление движения меняется раз в [turnIntervalMin, turnIntervalMax]. */
    turnIntervalMin: env("BOT_TURN_INTERVAL_MIN", 1),
    turnIntervalMax: env("BOT_TURN_INTERVAL_MAX", 3),
    /** Ближе этого расстояния к стене бот разворачивается к центру арены. */
    wallMargin: env("BOT_WALL_MARGIN", 150),
    /** Вероятность дополнительного выстрела в каждом намерении. */
    fireChance: env("BOT_FIRE_CHANCE", 0.1),
    /** Максимальное боковое смещение прицела, |aim.x| ≤ aimMax. */
    aimMax: env("BOT_AIM_MAX", 0.5),
    /** Через сколько секунд выбывший бот возвращается в ту же арену. */
    rejoinDelay: env("BOT_REJOIN_DELAY", 3),
    /** Сколько секунд подряд в битве не должно быть людей, чтобы бот ушёл сам. */
    humanlessLeaveDelay: env("BOT_HUMANLESS_LEAVE_DELAY", 60),
    /** Как часто бот запрашивает свойства битвы, в которой он участвует. */
    propertiesPollInterval: env("BOT_PROPERTIES_POLL_INTERVAL", 1),
};

export type BotPilotConfig = typeof botPilotConfig;

export default botPilotConfig;
