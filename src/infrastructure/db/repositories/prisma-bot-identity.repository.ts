import {randomUUID} from "node:crypto";
import {PrismaClient} from "@prisma/client";
import {BotIdentity, BotIdentityRepository} from "../../../application/bot/bot-identity.repository";

type Row = { id: string; profile_id: string | null };

const toIdentity = (row: Row): BotIdentity => ({id: row.id, profileId: row.profile_id});

/** Боты в Postgres (TASK-50): захват свободного — FOR UPDATE SKIP LOCKED. */
export class PrismaBotIdentityRepository implements BotIdentityRepository {
    constructor(private readonly prisma: PrismaClient) {
    }

    async claim(owner: string, leaseTtl: number): Promise<BotIdentity | null> {
        const rows = await this.prisma.$queryRaw<Row[]>`
            UPDATE "bots" b
            SET "claimed_by" = ${owner},
                "claimed_until" = now() + ${leaseTtl}::int * interval '1 second',
                "updated_at" = now()
            FROM (
                SELECT "id" FROM "bots"
                WHERE "claimed_until" IS NULL OR "claimed_until" < now()
                ORDER BY "created_at", "id"
                LIMIT 1
                FOR UPDATE SKIP LOCKED
            ) free
            WHERE b."id" = free."id"
            RETURNING b."id", b."profile_id"
        `;

        return rows.length ? toIdentity(rows[0]) : null;
    }

    async create(owner: string, leaseTtl: number): Promise<BotIdentity> {
        const rows = await this.prisma.$queryRaw<Row[]>`
            INSERT INTO "bots" ("id", "claimed_by", "claimed_until")
            VALUES (${randomUUID()}, ${owner}, now() + ${leaseTtl}::int * interval '1 second')
            RETURNING "id", "profile_id"
        `;

        return toIdentity(rows[0]);
    }

    async extend(owner: string, ids: string[], leaseTtl: number): Promise<void> {
        if (!ids.length) {
            return;
        }

        await this.prisma.$executeRaw`
            UPDATE "bots"
            SET "claimed_until" = now() + ${leaseTtl}::int * interval '1 second',
                "updated_at" = now()
            WHERE "claimed_by" = ${owner} AND "id" = ANY(${ids}::text[])
        `;
    }

    async release(owner: string, id: string): Promise<void> {
        await this.prisma.$executeRaw`
            UPDATE "bots"
            SET "claimed_by" = NULL, "claimed_until" = NULL, "updated_at" = now()
            WHERE "id" = ${id} AND "claimed_by" = ${owner}
        `;
    }

    async setProfileId(id: string, profileId: string): Promise<void> {
        await this.prisma.bot.updateMany({where: {id}, data: {profileId}});
    }
}

export default PrismaBotIdentityRepository;
