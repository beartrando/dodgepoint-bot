const deviceId = process.env.DEVICE_ID ?? 'bot-device-id-21';
const poolSize = Number(process.env.BOT_POOL_SIZE ?? 30);

if (!Number.isInteger(poolSize) || poolSize < 1) {
    throw new Error(`BOT_POOL_SIZE must be a positive integer, got "${process.env.BOT_POOL_SIZE}"`);
}

export const domainBattleConfig = {
    deviceId,
    /**
     * Сколько ботов (отдельных профилей) держит сервис. Бот одновременно в одной битве,
     * в битву зовут 10 — пула 30 хватает на три арены с ботами сразу (TASK-2).
     * На приглашение bot.connecting-request {battleId, slot} идёт любой свободный бот.
     */
    poolSize,
    /** Устройство бота slot: 0 — DEVICE_ID (прежний единственный бот), дальше DEVICE_ID-slot. */
    deviceIdFor(slot: number): string {
        return slot === 0 ? deviceId : `${deviceId}-${slot}`;
    },
};

export default domainBattleConfig;
