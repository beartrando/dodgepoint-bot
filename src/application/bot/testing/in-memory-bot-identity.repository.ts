import {randomUUID} from "node:crypto";
import {BotIdentity, BotIdentityRepository} from "../bot-identity.repository";

type Row = BotIdentity & { claimedBy: string | null; claimedUntil: number | null; createdAt: number };

/** Боты в памяти для тестов: та же семантика аренды, что у Postgres. */
export class InMemoryBotIdentityRepository implements BotIdentityRepository {
    readonly rows = new Map<string, Row>();
    private seq = 0;

    constructor(private readonly now: () => number = Date.now) {
    }

    async claim(owner: string, leaseTtl: number): Promise<BotIdentity | null> {
        await Promise.resolve();
        const free = [...this.rows.values()]
            .filter(row => row.claimedUntil === null || row.claimedUntil < this.now())
            .sort((a, b) => a.createdAt - b.createdAt)[0];

        if (!free) {
            return null;
        }

        free.claimedBy = owner;
        free.claimedUntil = this.now() + leaseTtl * 1000;

        return {id: free.id, profileId: free.profileId};
    }

    async create(owner: string, leaseTtl: number): Promise<BotIdentity> {
        await Promise.resolve();
        const row: Row = {
            id: randomUUID(), profileId: null, claimedBy: owner,
            claimedUntil: this.now() + leaseTtl * 1000, createdAt: this.seq++,
        };

        this.rows.set(row.id, row);

        return {id: row.id, profileId: null};
    }

    async extend(owner: string, ids: string[], leaseTtl: number): Promise<void> {
        for (const id of ids) {
            const row = this.rows.get(id);

            if (row?.claimedBy === owner) {
                row.claimedUntil = this.now() + leaseTtl * 1000;
            }
        }
    }

    async release(owner: string, id: string): Promise<void> {
        const row = this.rows.get(id);

        if (row?.claimedBy === owner) {
            row.claimedBy = null;
            row.claimedUntil = null;
        }
    }

    async setProfileId(id: string, profileId: string): Promise<void> {
        const row = this.rows.get(id);

        if (row) {
            row.profileId = profileId;
        }
    }

    /** Занятые сейчас. */
    claimed(): string[] {
        return [...this.rows.values()]
            .filter(row => row.claimedUntil !== null && row.claimedUntil >= this.now())
            .map(row => row.id);
    }
}

export default InMemoryBotIdentityRepository;
