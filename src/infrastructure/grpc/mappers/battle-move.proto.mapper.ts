import * as streamingProto from "../../../contracts/proto/streaming";
import * as battleProto from "../../../contracts/proto/battle";
import BattleId from "../../../domain/battle/value-objects/battle-id.vo";
import BattleIntent from "../../../domain/battle/value-objects/battle-intent.vo";

export class BattleMoveProtoMapper {
    /** seq — номер пакета в рамках битвы (1, 2, 3, …); 0 — не нумерован. */
    static toProto(battleId: BattleId, intent: BattleIntent, seq: number = 0): streamingProto.BattleMove {
        return streamingProto.BattleMove.create({
            battleId: battleId.value,
            intent: battleProto.BattleIntent.create({
                move: battleProto.Vec2.create({x: intent.move.x, y: intent.move.y}),
                aim: battleProto.Vec2.create({x: intent.aimX, y: 0}),
                switchTarget: battleProto.TargetSwitch.TARGET_SWITCH_NONE,
                fire: intent.fire,
            }),
            seq,
        });
    }
}

export default BattleMoveProtoMapper;
