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
    it("moves with a unit-length heading and aims within limits", () => {
        const pilot = new BotPilot({next: () => 0.25}, botPilotConfig);
        const intent = pilot.decide(battle(new Vec2(1000, 1000)), ME, NOW)!;

        expect(intent.move.length()).toBeCloseTo(1);
        expect(Math.abs(intent.aimX)).toBeLessThanOrEqual(botPilotConfig.aimMax);
    });

    it("turns toward the arena center near a wall", () => {
        const pilot = new BotPilot({next: () => 0.5}, botPilotConfig);
        const intent = pilot.decide(battle(new Vec2(50, 1000)), ME, NOW)!;

        expect(intent.move.x).toBeGreaterThan(0.9);
    });

    it("treats the round arena wall: turns to the center near the circle, far from the square edges", () => {
        const pilot = new BotPilot({next: () => 0.5}, botPilotConfig);
        // (300, 300) далеко от сторон квадрата 2000×2000, но у окружности (до центра ≈ 990 из 1000).
        const intent = pilot.decide(battle(new Vec2(300, 300)), ME, NOW)!;

        expect(intent.move.x).toBeCloseTo(Math.SQRT1_2, 5);
        expect(intent.move.y).toBeCloseTo(Math.SQRT1_2, 5);
    });

    it("сузившаяся арена (DODGEPOINT-34): разворачивается у текущей стены, а не у края карты", () => {
        const pilot = new BotPilot({next: () => 0.5}, botPilotConfig);
        // (1000, 1450): до центра 450 — у стены радиуса 500, хотя до края карты далеко.
        const intent = pilot.decide(battle(new Vec2(1000, 1450), ParticipantStateEnum.Active, 500), ME, NOW)!;

        expect(intent.move.y).toBeCloseTo(-1, 5);
    });

    it("does nothing when the bot is not active", () => {
        const pilot = new BotPilot({next: () => 0.5}, botPilotConfig);

        expect(pilot.decide(battle(new Vec2(1000, 1000), ParticipantStateEnum.Eliminated), ME, NOW)).toBeNull();
    });

    it("DODGEPOINT-37: заряжает способность правым стиком вверх или вниз с силой 0.5..1", () => {
        // next(): направление и интервал нового состояния, разворот — направление, прицел,
        // затем заряд (< chargeChance), сила, слот.
        const values = [0, 0, 0, 0, 0.1, 0.9, 0.2];
        const pilot = new BotPilot({next: () => values.shift() ?? 0.2}, {...botPilotConfig, chargeChance: 0.5, turnIntervalMin: 0, turnIntervalMax: 0});
        const intent = pilot.decide(battle(new Vec2(1000, 1000)), ME, NOW)!;

        expect(Math.abs(intent.aimY)).toBeGreaterThanOrEqual(0.5);
        expect(Math.abs(intent.aimY)).toBeLessThanOrEqual(1);
    });

    it("DODGEPOINT-37: при chargeChance = 0 способности не заряжает", () => {
        const pilot = new BotPilot({next: () => 0.3}, {...botPilotConfig, chargeChance: 0, turnIntervalMin: 0, turnIntervalMax: 0});

        expect(pilot.decide(battle(new Vec2(1000, 1000)), ME, NOW)!.aimY).toBe(0);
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
