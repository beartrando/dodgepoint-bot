import BattleEntity from "../battle.entity";
import BattleIntent from "../value-objects/battle-intent.vo";
import ProfileId from "../../profile/value-objects/profile-id.vo";
import ParticipantStateEnum from "../enums/participant-state.enum";
import Vec2 from "../../common/value-objects/vec2.vo";
import RandomSource from "./random-source";
import {BotPilotConfig} from "../config/config";

type PilotState = {
    heading: Vec2;
    aimX: number;
    aimY: number;
    nextTurnAt: number;
};

/**
 * Простое поведение бота: случайное направление движения, которое меняется
 * раз в turnIntervalMin–turnIntervalMax секунд; у стены — разворот к центру арены.
 * Стреляет сервер автоогнём; с каждым разворотом бот поворачивает прицел и с
 * вероятностью chargeChance заряжает одну из способностей правым стиком
 * (DODGEPOINT-37): вверх или вниз, с силой 0.5..1. Касаясь лутбокса с оружием,
 * берёт его тапом с вероятностью pickChance на каждом намерении (DODGEPOINT-38).
 */
export class BotPilot {
    private readonly states = new Map<string, PilotState>();

    constructor(
        private readonly random: RandomSource,
        private readonly config: BotPilotConfig,
    ) {
    }

    /** Намерение для участника me в битве; null — действовать не нужно. */
    decide(battle: BattleEntity, me: ProfileId, now: Date): BattleIntent | null {
        const self = battle.participant(me);

        if (!self || self.state !== ParticipantStateEnum.Active) {
            return null;
        }

        const state = this.state(battle.id.value, now);

        if (now.getTime() >= state.nextTurnAt) {
            state.heading = this.randomDirection();
            state.aimX = (this.random.next() * 2 - 1) * this.config.aimMax;
            state.aimY = this.chargeAxis();
            state.nextTurnAt = now.getTime() + this.turnInterval();
        }

        const heading = this.avoidWalls(battle, self.position, state.heading);

        state.heading = heading;

        return BattleIntent.create(heading, state.aimX, state.aimY, this.wantsPick(battle, self.position, self.radius ?? 0));
    }

    forget(battleId: string): void {
        this.states.delete(battleId);
    }

    private state(battleId: string, now: Date): PilotState {
        let state = this.states.get(battleId);

        if (!state) {
            state = {heading: this.randomDirection(), aimX: 0, aimY: 0, nextTurnAt: now.getTime() + this.turnInterval()};
            this.states.set(battleId, state);
        }

        return state;
    }

    /**
     * У стены направление разворачивается к центру арены. Арена круглая:
     * вписанный в mapWidth × mapHeight круг, стена — на текущем радиусе arenaRadius
     * (арена сужается); «у стены» — ближе wallMargin к окружности.
     */
    private avoidWalls(battle: BattleEntity, position: Vec2, heading: Vec2): Vec2 {
        if (!battle.mapWidth || !battle.mapHeight) {
            return heading;
        }

        const center = new Vec2(battle.mapWidth / 2, battle.mapHeight / 2);
        const fullRadius = Math.min(battle.mapWidth, battle.mapHeight) / 2;
        const radius = battle.arenaRadius > 0 ? Math.min(battle.arenaRadius, fullRadius) : fullRadius;
        const toCenter = center.sub(position);

        if (toCenter.length() < radius - this.config.wallMargin) {
            return heading;
        }

        const direction = toCenter.normalize();

        return direction.isZero() ? heading : direction;
    }

    /** Касается лутбокса с оружием и решил взять. */
    private wantsPick(battle: BattleEntity, position: Vec2, radius: number): boolean {
        const touching = battle.weaponPickups.some(p => p.position.sub(position).length() <= p.radius + radius);

        return touching && this.random.next() < this.config.pickChance;
    }

    /** Заряд способности: 0 — не заряжать; иначе ±(0.5..1), знак — слот. */
    private chargeAxis(): number {
        if (this.random.next() >= this.config.chargeChance) {
            return 0;
        }

        const strength = 0.5 + this.random.next() * 0.5;

        return this.random.next() < 0.5 ? strength : -strength;
    }

    private randomDirection(): Vec2 {
        const angle = this.random.next() * Math.PI * 2;

        return new Vec2(Math.cos(angle), Math.sin(angle));
    }

    private turnInterval(): number {
        const {turnIntervalMin, turnIntervalMax} = this.config;

        return (turnIntervalMin + this.random.next() * Math.max(0, turnIntervalMax - turnIntervalMin)) * 1000;
    }
}

export default BotPilot;
