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
    /** Новый курс — раз в [turnIntervalMin, turnIntervalMax] (TASK-54: с инерцией реже и плавнее). */
    turnIntervalMin: env("BOT_TURN_INTERVAL_MIN", 3),
    turnIntervalMax: env("BOT_TURN_INTERVAL_MAX", 7),
    /** Новый курс отклоняется от текущего не больше чем на ± столько градусов. */
    wanderAngle: env("BOT_WANDER_ANGLE", 100),
    /** Стик поворачивается к новому курсу не быстрее, градусов в секунду. */
    turnRate: env("BOT_TURN_RATE", 45),
    /** Газ (отклонение левого стика) на курсе — от throttleMin до 1. */
    throttleMin: env("BOT_THROTTLE_MIN", 0.6),
    /** Ближе этого расстояния к стене бот уходит к центру арены (тормозной путь при 3 с — около 100). */
    wallMargin: env("BOT_WALL_MARGIN", 250),
    /** Разброс курса к центру у стены, ± градусов. */
    wallSpread: env("BOT_WALL_SPREAD", 30),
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
