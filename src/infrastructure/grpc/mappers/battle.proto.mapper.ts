import * as battleProto from "../../../contracts/proto/battle";
import BattleEntity from "../../../domain/battle/battle.entity";
import BattleStatusProtoMapper from "./battle/battle-status.proto.mapper";
import BattleId from "../../../domain/battle/value-objects/battle-id.vo";
import ProfileId from "../../../domain/profile/value-objects/profile-id.vo";
import ParticipantStateEnum from "../../../domain/battle/enums/participant-state.enum";
import Vec2 from "../../../domain/common/value-objects/vec2.vo";

const participantState = (state: battleProto.ParticipantState): ParticipantStateEnum => {
    switch (state) {
        case battleProto.ParticipantState.PARTICIPANT_ELIMINATED:
            return ParticipantStateEnum.Eliminated;
        case battleProto.ParticipantState.PARTICIPANT_LEFT:
            return ParticipantStateEnum.Left;
        default:
            return ParticipantStateEnum.Active;
    }
};

export class BattleProtoMapper {
    /** Снимок engine; карта — из свойств битвы (в BattleObject её нет). */
    static toDomain(battle: battleProto.BattleObject, map?: { width: number; height: number }): BattleEntity {
        return BattleEntity.create({
            id: new BattleId(battle.id),
            status: BattleStatusProtoMapper.toDomain(battle.status),
            playerIds: battle.participants.map(p => new ProfileId(p.profileId)),
            mapWidth: map?.width ?? 0,
            mapHeight: map?.height ?? 0,
            arenaRadius: battle.arenaRadius ?? 0,
            participants: battle.participants.map(p => ({
                id: new ProfileId(p.profileId),
                state: participantState(p.state),
                position: new Vec2(p.position?.x ?? 0, p.position?.y ?? 0),
                radius: p.radius ?? 0,
            })),
            weaponPickups: battle.pickups
                .filter(p => (p.weapon ?? battleProto.WeaponPattern.WEAPON_PATTERN_UNKNOWN) !== battleProto.WeaponPattern.WEAPON_PATTERN_UNKNOWN)
                .map(p => ({position: new Vec2(p.position?.x ?? 0, p.position?.y ?? 0), radius: p.radius ?? 0})),
        });
    }
}

export default BattleProtoMapper;
