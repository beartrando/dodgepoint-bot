const deviceId = process.env.DEVICE_ID ?? 'bot-device-id-21';
const poolSize = Number(process.env.BOT_POOL_SIZE ?? 10);

if (!Number.isInteger(poolSize) || poolSize < 1) {
    throw new Error(`BOT_POOL_SIZE must be a positive integer, got "${process.env.BOT_POOL_SIZE}"`);
}

export const domainBattleConfig = {
    deviceId,
    /**
     * Сколько ботов (отдельных профилей) держит сервис. Каждый бот может быть
     * в нескольких битвах сразу; matchmaking зовёт в битву ботов по slot
     * (bot.connecting-request {battleId, slot}), slot → бот slot % poolSize.
     */
    poolSize,
    /** Устройство бота slot: 0 — DEVICE_ID (прежний единственный бот), дальше DEVICE_ID-slot. */
    deviceIdFor(slot: number): string {
        return slot === 0 ? deviceId : `${deviceId}-${slot}`;
    },
};

export default domainBattleConfig;
