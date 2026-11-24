import Vec2 from "../../common/value-objects/vec2.vo";

/** Намерение бота на ближайший срок: движение, прицел, дополнительный выстрел. */
export class BattleIntent {
    private constructor(
        readonly move: Vec2,
        readonly aimX: number,
        readonly fire: boolean,
    ) {
    }

    static create(move: Vec2, aimX: number, fire: boolean): BattleIntent {
        return new BattleIntent(
            move.length() > 1 ? move.normalize() : move,
            Math.max(-1, Math.min(1, aimX)),
            fire,
        );
    }
}

export default BattleIntent;
