import BotFleet, {FleetBot} from "./bot-fleet";
import InMemoryBotIdentityRepository from "./testing/in-memory-bot-identity.repository";
import {BotIdentity} from "./bot-identity.repository";
import BattleId from "../../domain/battle/value-objects/battle-id.vo";
import ConnectingBattleRequestConsumer from "../../infrastructure/message/consumers/connecting-battle-request";

jest.mock("@shared/logger", () => ({
    __esModule: true,
    default: {log: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()},
}));

const CONFIG = {owner: "bot-a", leaseTtl: 60, idleTimeout: 30, startTimeout: 30};

/** Бот-заглушка: свободен, пока его не позвали; позвали — в битве, пока не отпустили. */
class FakeBot implements FleetBot {
    started = false;
    stopped = false;
    battles: string[] = [];
    delivered: object[] = [];

    constructor(readonly identity: BotIdentity, private readonly failStart = false) {
    }

    async start(): Promise<void> {
        if (this.failStart) {
            throw new Error("auth down");
        }

        this.started = true;
    }

    async stop(): Promise<void> {
        this.stopped = true;
    }

    isFree(): boolean {
        return this.started && !this.stopped && this.battles.length === 0;
    }

    async invite(battleId: BattleId): Promise<boolean> {
        if (!this.isFree()) {
            return false;
        }

        this.battles.push(battleId.value);
        return true;
    }

    async deliver(request: object): Promise<void> {
        this.delivered.push(request);
    }

    async profileId(): Promise<string | null> {
        return `profile-of-${this.identity.id}`;
    }

    /** Битва кончилась — бот свободен. */
    finish(): void {
        this.battles = [];
    }
}

describe("BotFleet: боты по требованию (TASK-50)", () => {
    let clock: number;
    let repository: InMemoryBotIdentityRepository;
    let bots: FakeBot[];
    let failStart: boolean;

    const now = () => clock;
    const advance = (seconds: number) => clock += seconds * 1000;
    const fleet = (owner = CONFIG.owner) => new BotFleet(
        repository,
        identity => {
            const bot = new FakeBot(identity, failStart);
            bots.push(bot);
            return bot;
        },
        {...CONFIG, owner},
        now,
    );
    const battle = (id: string) => new BattleId(id);
    const flush = () => new Promise(resolve => setImmediate(resolve));

    beforeEach(() => {
        clock = 1_000_000;
        repository = new InMemoryBotIdentityRepository(now);
        bots = [];
        failStart = false;
    });

    it("в простое ботов нет; приглашение без свободных создаёт нового бота с новым UUID", async () => {
        const subject = fleet();

        expect(subject.size()).toBe(0);
        expect(repository.rows.size).toBe(0);

        expect(await subject.invite(battle("b1"))).toBe(true);

        expect(subject.size()).toBe(1);
        expect(repository.rows.size).toBe(1);
        expect(bots[0].battles).toEqual(["b1"]);
        expect(repository.claimed()).toEqual([bots[0].identity.id]);

        await flush();
        expect([...repository.rows.values()][0].profileId).toBe(`profile-of-${bots[0].identity.id}`);
    });

    it("10 приглашений в одну битву — 10 разных ботов", async () => {
        const subject = fleet();

        const accepted = await Promise.all(Array.from({length: 10}, () => subject.invite(battle("b1"))));

        expect(accepted.every(Boolean)).toBe(true);
        expect(new Set(bots.map(bot => bot.identity.id)).size).toBe(10);
        expect(repository.rows.size).toBe(10);
    });

    it("свободный поднятый бот идёт раньше создания нового", async () => {
        const subject = fleet();
        await subject.invite(battle("b1"));
        bots[0].finish();

        await subject.invite(battle("b2"));

        expect(bots).toHaveLength(1);
        expect(bots[0].battles).toEqual(["b2"]);
        expect(repository.rows.size).toBe(1);
    });

    it("свободный дольше idleTimeout гаснет и освобождается в базе; следующий бой берёт его из базы", async () => {
        const subject = fleet();
        await subject.invite(battle("b1"));
        const id = bots[0].identity.id;
        bots[0].finish();

        await subject.reap();
        advance(CONFIG.idleTimeout - 1);
        await subject.reap();
        expect(bots[0].stopped).toBe(false);

        advance(1);
        await subject.reap();
        expect(bots[0].stopped).toBe(true);
        expect(subject.size()).toBe(0);
        expect(repository.claimed()).toEqual([]);

        await subject.invite(battle("b2"));

        expect(bots).toHaveLength(2);
        expect(bots[1].identity.id).toBe(id); // тот же бот из базы, новый профиль не создан
        expect(repository.rows.size).toBe(1);
    });

    it("занятый бот не гаснет, его аренда продлевается", async () => {
        const subject = fleet();
        await subject.invite(battle("b1"));

        for (let i = 0; i < 30; i++) {
            advance(5);
            await subject.reap();
        }

        expect(bots[0].stopped).toBe(false);
        expect(repository.claimed()).toEqual([bots[0].identity.id]);
    });

    it("после перезапуска сервиса боты берутся из базы, новые не плодятся", async () => {
        const before = fleet("bot-a");
        await Promise.all([before.invite(battle("b1")), before.invite(battle("b1"))]);
        await before.stop();
        expect(repository.claimed()).toEqual([]);

        const after = fleet("bot-b");
        await Promise.all([after.invite(battle("b2")), after.invite(battle("b2"))]);

        expect(repository.rows.size).toBe(2);
        expect(new Set(bots.slice(2).map(bot => bot.identity.id)))
            .toEqual(new Set(bots.slice(0, 2).map(bot => bot.identity.id)));
    });

    it("одновременные приглашения не отдают одного бота в две битвы", async () => {
        const first = fleet("bot-a");
        await Promise.all([first.invite(battle("x")), first.invite(battle("x"))]);
        await first.stop(); // в базе два свободных бота

        // два экземпляра сервиса и по три приглашения в каждом — разом
        const a = fleet("bot-a");
        const b = fleet("bot-b");
        await Promise.all([
            a.invite(battle("b1")), a.invite(battle("b2")), a.invite(battle("b3")),
            b.invite(battle("b4")), b.invite(battle("b5")), b.invite(battle("b6")),
        ]);

        const live = bots.slice(2);
        expect(live).toHaveLength(6);
        expect(new Set(live.map(bot => bot.identity.id)).size).toBe(6);
        expect(live.every(bot => bot.battles.length === 1)).toBe(true);
        expect(repository.rows.size).toBe(6); // 2 из базы + 4 новых
    });

    it("упавший экземпляр не продлевает аренду — его боты освобождаются через leaseTtl", async () => {
        const crashed = fleet("bot-a");
        await crashed.invite(battle("b1"));
        const id = bots[0].identity.id;

        advance(CONFIG.leaseTtl - 1);
        const other = fleet("bot-b");
        await other.invite(battle("b2"));
        expect(bots[1].identity.id).not.toBe(id);

        advance(2);
        await other.invite(battle("b3"));
        expect(bots[2].identity.id).toBe(id);
    });

    it("бот не поднялся — приглашение с ошибкой, бот освобождён в базе", async () => {
        const subject = fleet();
        failStart = true;

        await expect(subject.invite(battle("b1"))).rejects.toThrow("auth down");

        expect(subject.size()).toBe(0);
        expect(repository.claimed()).toEqual([]);
    });

    it("запрос в WebSocket уходит своему боту; погашенному — отбрасывается", async () => {
        const subject = fleet();
        await subject.invite(battle("b1"));
        const id = bots[0].identity.id;

        await subject.deliver(id, {start: {battleId: "b1"}});
        expect(bots[0].delivered).toEqual([{start: {battleId: "b1"}}]);

        await subject.stop();
        await expect(subject.deliver(id, {start: {battleId: "b1"}})).resolves.toBeUndefined();
    });

    it("bot.connecting-request: пачка из 10 сообщений сажает 10 ботов", async () => {
        const subject = fleet();
        const consumer = new ConnectingBattleRequestConsumer(subject);

        await consumer.execute("t", 0, Array.from({length: 10}, (_, slot) => ({battleId: "b1", slot})));

        expect(bots).toHaveLength(10);
        expect(bots.every(bot => bot.battles[0] === "b1")).toBe(true);
    });
});
