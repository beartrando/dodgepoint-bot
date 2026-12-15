import {hostname} from "node:os";
import {randomUUID} from "node:crypto";

const positive = (name: string, fallback: number): number => {
    const value = Number(process.env[name] ?? fallback);

    if (!Number.isFinite(value) || value <= 0) {
        throw new Error(`${name} must be a positive number, got "${process.env[name]}"`);
    }

    return value;
};

const leaseTtl = positive("BOT_LEASE_TTL", 60);
const reapInterval = positive("BOT_REAP_INTERVAL", 5);

if (reapInterval * 3 > leaseTtl) {
    throw new Error(`BOT_LEASE_TTL (${leaseTtl}) must be at least 3 × BOT_REAP_INTERVAL (${reapInterval})`);
}

/** Боты по требованию (TASK-50). */
export const fleetConfig = {
    /** Этот экземпляр бот-сервиса — владелец аренды ботов в базе. */
    owner: `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`,
    /** Аренда бота в базе, с: упавший экземпляр её не продлевает — бот освобождается. */
    leaseTtl,
    /** Как часто, с, гасить свободных ботов и продлевать аренду остальных. */
    reapInterval,
    /** Сколько секунд свободный бот ждёт нового приглашения, прежде чем погаснуть. */
    idleTimeout: positive("BOT_IDLE_TIMEOUT", 30),
    /** Сколько секунд ждать подъёма бота (вход, WebSocket). */
    startTimeout: positive("BOT_START_TIMEOUT", 30),
};

export default fleetConfig;
