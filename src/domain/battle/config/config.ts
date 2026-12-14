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
    /** Вероятность, что на очередном развороте бот заряжает способность правым стиком. */
    chargeChance: env("BOT_CHARGE_CHANCE", 0.5),
    /** Вероятность на каждом намерении, что бот, касаясь лутбокса с оружием, берёт его (DODGEPOINT-38). */
    pickChance: env("BOT_PICK_CHANCE", 0.3),
    /** Максимальный поворот выстрела, доля от предельного угла: |aim.x| ≤ aimMax. */
    aimMax: env("BOT_AIM_MAX", 0.5),
    /** Через сколько секунд выбывший бот возвращается в ту же арену. */
    rejoinDelay: env("BOT_REJOIN_DELAY", 3),
    /** Через сколько секунд без снимков бот забывает битву и снова свободен (TASK-44). */
    battleStaleAfter: env("BOT_BATTLE_STALE_AFTER", 60),
    /**
     * Уход ботов с арены (TASK-21): раз в departureInterval секунд бот решает, уйти ли.
     * Решает, только когда участников (людей и ботов) не меньше departureThreshold;
     * вероятность ухода 1 / (departureBattleSize − N), при N ≥ departureBattleSize — 1.
     */
    departureInterval: env("BOT_DEPARTURE_INTERVAL", 5),
    departureThreshold: env("BOT_DEPARTURE_THRESHOLD", 15),
    departureBattleSize: env("BOT_DEPARTURE_BATTLE_SIZE", 20),
};

export type BotPilotConfig = typeof botPilotConfig;

export default botPilotConfig;
