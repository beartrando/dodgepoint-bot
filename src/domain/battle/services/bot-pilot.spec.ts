import BotPilot from "./bot-pilot";
import BattleEntity from "../battle.entity";
import BattleId from "../value-objects/battle-id.vo";
import BattleStatus from "../value-objects/battle-status.vo";
import BattleStatusEnum from "../enums/battle-status.enum";
import ParticipantStateEnum from "../enums/participant-state.enum";
import ProfileId from "../../profile/value-objects/profile-id.vo";
import Vec2 from "../../common/value-objects/vec2.vo";
import botPilotConfig from "../config/config";

const ME = new ProfileId("bot");
const NOW = new Date("2026-01-01T00:00:00.000Z");

const battle = (position: Vec2, state = ParticipantStateEnum.Active, arenaRadius = 0): BattleEntity => BattleEntity.create({
    id: new BattleId("b1"),
    status: new BattleStatus(BattleStatusEnum.Started),
    playerIds: [ME],
    mapWidth: 2000,
    mapHeight: 2000,
    participants: [{id: ME, state, position}],
    arenaRadius,
});

describe("BotPilot", () => {
    /** Решения каждые 100 мс в течение seconds; бот стоит на месте. Все намерения. */
    const steer = (pilot: BotPilot, at: BattleEntity, seconds: number) => {
        const intents = [];

        for (let ms = 0; ms <= seconds * 1000; ms += 100) {
            intents.push(pilot.decide(at, ME, new Date(NOW.getTime() + ms))!);
        }

        return intents;
    };

    const angle = (v: Vec2) => Math.atan2(v.y, v.x);
    const turn = (a: Vec2, b: Vec2) => Math.abs(Math.atan2(Math.sin(angle(b) - angle(a)), Math.cos(angle(b) - angle(a)))) * 180 / Math.PI;

    it("газ в пределах throttleMin..1, прицел в пределах aimMax", () => {
        const pilot = new BotPilot({next: () => 0.25}, botPilotConfig);

        for (const intent of steer(pilot, battle(new Vec2(1000, 1000)), 20)) {
            expect(intent.move.length()).toBeGreaterThanOrEqual(botPilotConfig.throttleMin - 1e-9);
            expect(intent.move.length()).toBeLessThanOrEqual(1 + 1e-9);
            expect(Math.abs(intent.aimX)).toBeLessThanOrEqual(botPilotConfig.aimMax);
        }
    });

    it("TASK-54: органично — стик поворачивается не быстрее turnRate, курс меняется не чаще turnIntervalMin", () => {
        let n = 0;
        const values = [0.1, 0.9, 0.3, 0.7, 0.5, 0.2, 0.8];
        const pilot = new BotPilot({next: () => values[n++ % values.length]}, botPilotConfig);
        const intents = steer(pilot, battle(new Vec2(1000, 1000)), 30);
        let changes = 0;

        for (let i = 1; i < intents.length; i++) {
            const step = turn(intents[i - 1].move, intents[i].move);

            expect(step).toBeLessThanOrEqual(botPilotConfig.turnRate * 0.1 + 1e-6);
            if (step > 1e-6 && turn(intents[i - 2]?.move ?? intents[i - 1].move, intents[i - 1].move) < 1e-6) changes++;
        }

        // Повороты начинаются не чаще раза в turnIntervalMin секунд.
        expect(changes).toBeLessThanOrEqual(Math.ceil(30 / botPilotConfig.turnIntervalMin));
        expect(changes).toBeGreaterThan(0);
    });

    it("у стены плавно уходит к центру арены", () => {
        const pilot = new BotPilot({next: () => 0.5}, botPilotConfig);
        const intents = steer(pilot, battle(new Vec2(50, 1000)), 8);

        expect(intents[intents.length - 1].move.normalize().x).toBeGreaterThan(0.99);
    });

    it("стена круглая: у окружности уходит к центру, хотя до сторон квадрата далеко", () => {
        const pilot = new BotPilot({next: () => 0.5}, botPilotConfig);
        // (300, 300) далеко от сторон квадрата 2000×2000, но у окружности (до центра ≈ 990 из 1000).
        const last = steer(pilot, battle(new Vec2(300, 300)), 8).pop()!.move.normalize();

        expect(last.x).toBeCloseTo(Math.SQRT1_2, 3);
        expect(last.y).toBeCloseTo(Math.SQRT1_2, 3);
    });

    it("сузившаяся арена (DODGEPOINT-34): уходит от текущей стены, а не от края карты", () => {
        const pilot = new BotPilot({next: () => 0.5}, botPilotConfig);
        // (1000, 1450): до центра 450 — у стены радиуса 500, хотя до края карты далеко.
        const last = steer(pilot, battle(new Vec2(1000, 1450), ParticipantStateEnum.Active, 500), 8).pop()!.move.normalize();

        expect(last.y).toBeCloseTo(-1, 3);
    });

    it("does nothing when the bot is not active", () => {
        const pilot = new BotPilot({next: () => 0.5}, botPilotConfig);

        expect(pilot.decide(battle(new Vec2(1000, 1000), ParticipantStateEnum.Eliminated), ME, NOW)).toBeNull();
    });

    it("TASK-61: вертикаль правого стика не трогает — второстепенного оружия нет", () => {
        const pilot = new BotPilot({next: () => 0.9}, {...botPilotConfig, turnIntervalMin: 0, turnIntervalMax: 0});
        const intent = pilot.decide(battle(new Vec2(1000, 1000)), ME, NOW)!;

        expect(intent.aimY).toBe(0);
        expect(Math.abs(intent.aimX)).toBeGreaterThan(0);
    });

    it("DODGEPOINT-38: касаясь лутбокса с оружием, берёт его тапом; не касаясь — нет", () => {
        const withWeapon = (at: Vec2) => BattleEntity.create({
            id: new BattleId("b1"),
            status: new BattleStatus(BattleStatusEnum.Started),
            playerIds: [ME],
            mapWidth: 2000,
            mapHeight: 2000,
            participants: [{id: ME, state: ParticipantStateEnum.Active, position: new Vec2(1000, 1000), radius: 18}],
            weaponPickups: [{position: at, radius: 14}],
        });
        const pilot = new BotPilot({next: () => 0.1}, {...botPilotConfig, pickChance: 0.3});

        expect(pilot.decide(withWeapon(new Vec2(1020, 1000)), ME, NOW)!.pick).toBe(true);
        expect(pilot.decide(withWeapon(new Vec2(1100, 1000)), ME, NOW)!.pick).toBe(false);
        expect(new BotPilot({next: () => 0.1}, {...botPilotConfig, pickChance: 0}).decide(withWeapon(new Vec2(1020, 1000)), ME, NOW)!.pick).toBe(false);
    });
});
