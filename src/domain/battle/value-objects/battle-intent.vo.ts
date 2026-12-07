import Vec2 from "../../common/value-objects/vec2.vo";

const clamp = (value: number): number => Math.max(-1, Math.min(1, value));

/**
 * Намерение бота на ближайший срок: движение (левый стик) и правый стик
 * (DODGEPOINT-37): aimX — поворот выстрелов относительно цели, aimY — заряд
 * способностей (> 0 — слот вверх, < 0 — вниз).
 */
export class BattleIntent {
    private constructor(
        readonly move: Vec2,
        readonly aimX: number,
        readonly aimY: number,
    ) {
    }

    static create(move: Vec2, aimX: number, aimY: number = 0): BattleIntent {
        return new BattleIntent(move.length() > 1 ? move.normalize() : move, clamp(aimX), clamp(aimY));
    }
}

export default BattleIntent;
