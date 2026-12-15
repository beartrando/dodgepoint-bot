import BattleEntity from "../battle.entity";
import BattleIntent from "../value-objects/battle-intent.vo";
import ProfileId from "../../profile/value-objects/profile-id.vo";
import ParticipantStateEnum from "../enums/participant-state.enum";
import Vec2 from "../../common/value-objects/vec2.vo";
import RandomSource from "./random-source";
import {BotPilotConfig} from "../config/config";

const DEG = Math.PI / 180;

type PilotState = {
    /** Куда бот ведёт стик сейчас, радианы. */
    heading: number;
    /** Куда хочет повернуть, радианы. */
    desired: number;
    /** Насколько отклонён левый стик, 0..1. */
    throttle: number;
    aimX: number;
    nextTurnAt: number;
    /** Когда решал в прошлый раз (мс); от него считается поворот. */
    lastAt: number;
};

/**
 * Поведение бота — органичное блуждание (TASK-54): у участников инерция (разгон и
 * остановка по несколько секунд), поэтому бот не дёргает стик, а ведёт его плавно.
 * Раз в turnIntervalMin–turnIntervalMax секунд выбирает новое желаемое направление —
 * текущее, отклонённое не больше чем на ±wanderAngle, и новый газ throttleMin..1;
 * стик поворачивается к желаемому не быстрее turnRate. У стены (ближе wallMargin)
 * желаемое — к центру арены с небольшим разбросом.
 * Стреляет сервер автоогнём; с каждой сменой курса бот поворачивает прицел (aim.x;
 * второстепенного оружия нет — TASK-61). Касаясь лутбокса с оружием, берёт его тапом
 * с вероятностью pickChance на каждом намерении (DODGEPOINT-38).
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
        const toCenter = this.wallEscape(battle, self.position);

        if (toCenter !== null) {
            // У стены — к центру, с разбросом, чтобы боты не сходились в одну точку.
            state.desired = toCenter + this.spread(this.config.wallSpread);
            state.nextTurnAt = Math.max(state.nextTurnAt, now.getTime() + this.turnInterval());
        } else if (now.getTime() >= state.nextTurnAt) {
            state.desired = state.heading + this.spread(this.config.wanderAngle);
            state.throttle = this.config.throttleMin + this.random.next() * (1 - this.config.throttleMin);
            state.aimX = (this.random.next() * 2 - 1) * this.config.aimMax;
            state.nextTurnAt = now.getTime() + this.turnInterval();
        }

        const dt = Math.max(0, now.getTime() - state.lastAt) / 1000;
        state.heading = this.turnToward(state.heading, state.desired, this.config.turnRate * DEG * dt);
        state.lastAt = now.getTime();

        const move = new Vec2(Math.cos(state.heading), Math.sin(state.heading)).scale(state.throttle);

        return BattleIntent.create(move, state.aimX, 0, this.wantsPick(battle, self.position, self.radius ?? 0));
    }

    forget(battleId: string): void {
        this.states.delete(battleId);
    }

    private state(battleId: string, now: Date): PilotState {
        let state = this.states.get(battleId);

        if (!state) {
            const heading = this.random.next() * Math.PI * 2;

            state = {heading, desired: heading, throttle: 1, aimX: 0, nextTurnAt: now.getTime() + this.turnInterval(), lastAt: now.getTime()};
            this.states.set(battleId, state);
        }

        return state;
    }

    /**
     * Направление к центру арены (радианы), если бот у стены; иначе null. Арена
     * круглая: вписанный в mapWidth × mapHeight круг, стена — на текущем радиусе
     * arenaRadius (арена сужается); «у стены» — ближе wallMargin к окружности.
     */
    private wallEscape(battle: BattleEntity, position: Vec2): number | null {
        if (!battle.mapWidth || !battle.mapHeight) {
            return null;
        }

        const center = new Vec2(battle.mapWidth / 2, battle.mapHeight / 2);
        const fullRadius = Math.min(battle.mapWidth, battle.mapHeight) / 2;
        const radius = battle.arenaRadius > 0 ? Math.min(battle.arenaRadius, fullRadius) : fullRadius;
        const toCenter = center.sub(position);

        if (toCenter.length() < radius - this.config.wallMargin || toCenter.length() < 1e-9) {
            return null;
        }

        return Math.atan2(toCenter.y, toCenter.x);
    }

    /** Угол from, повёрнутый к to кратчайшим путём не больше чем на step. */
    private turnToward(from: number, to: number, step: number): number {
        const diff = Math.atan2(Math.sin(to - from), Math.cos(to - from));

        return Math.abs(diff) <= step ? to : from + Math.sign(diff) * step;
    }

    /** Случайное отклонение в ±degrees, радианы. */
    private spread(degrees: number): number {
        return (this.random.next() * 2 - 1) * degrees * DEG;
    }

    /** Касается лутбокса с оружием и решил взять. */
    private wantsPick(battle: BattleEntity, position: Vec2, radius: number): boolean {
        const touching = battle.weaponPickups.some(p => p.position.sub(position).length() <= p.radius + radius);

        return touching && this.random.next() < this.config.pickChance;
    }

    private turnInterval(): number {
        const {turnIntervalMin, turnIntervalMax} = this.config;

        return (turnIntervalMin + this.random.next() * Math.max(0, turnIntervalMax - turnIntervalMin)) * 1000;
    }
}

export default BotPilot;
