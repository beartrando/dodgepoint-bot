import BotBattlesRegistry from "./bot-battles.registry";
import BattleEntity from "../../domain/battle/battle.entity";
import BattleId from "../../domain/battle/value-objects/battle-id.vo";
import BattleStatus from "../../domain/battle/value-objects/battle-status.vo";
import BattleStatusEnum from "../../domain/battle/enums/battle-status.enum";

jest.mock("@shared/logger", () => ({
    __esModule: true,
    default: {log: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()},
}));

const battle = (id: string) => BattleEntity.create({
    id: new BattleId(id),
    status: new BattleStatus(BattleStatusEnum.Started),
    playerIds: [],
    participants: [],
});

/** TASK-44: битва, по которой давно нет снимков (engine её не ведёт), не держит бота занятым. */
describe("BotBattlesRegistry: битвы без снимков", () => {
    it("без снимков дольше staleAfter битва забывается — бот свободен", () => {
        let now = 0;
        const registry = new BotBattlesRegistry(60, () => now);

        registry.update(battle("b1"));
        now = 59_000;
        expect(registry.isBusy()).toBe(true);

        now = 60_000;
        expect(registry.isBusy()).toBe(false);
        expect(registry.participates("b1")).toBe(false);
        expect(registry.battles()).toEqual([]);
    });

    it("снимки продолжают приходить — битва остаётся", () => {
        let now = 0;
        const registry = new BotBattlesRegistry(60, () => now);

        for (now = 0; now <= 300_000; now += 30_000) {
            registry.update(battle("b1"));
        }

        expect(registry.isBusy()).toBe(true);
        expect(registry.battles().map(b => b.id.value)).toEqual(["b1"]);
    });

    it("staleAfter = 0 — битвы не забываются", () => {
        let now = 0;
        const registry = new BotBattlesRegistry(0, () => now);

        registry.update(battle("b1"));
        now = 10 * 3600_000;

        expect(registry.isBusy()).toBe(true);
    });
});
