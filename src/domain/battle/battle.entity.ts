import BattleStatus from "./value-objects/battle-status.vo";
import BattleStatusEnum from "./enums/battle-status.enum";
import BattleId from "./value-objects/battle-id.vo";
import ProfileId from "../profile/value-objects/profile-id.vo";
import ParticipantStateEnum from "./enums/participant-state.enum";
import Vec2 from "../common/value-objects/vec2.vo";

/** Участник битвы глазами бота: только то, что нужно для решения. */
export type BattleParticipantView = {
    id: ProfileId;
    state: ParticipantStateEnum;
    position: Vec2;
    /** Хитбокс; нет — 0. */
    radius?: number;
};

/** Лутбокс с оружием (DODGEPOINT-38): подбирается тапом, когда бот его касается. */
export type WeaponPickupView = {
    position: Vec2;
    radius: number;
};

export type BattleEntityProps = {
    id: BattleId;
    status?: BattleStatus;
    playerIds?: ProfileId[];
    mapWidth?: number;
    mapHeight?: number;
    /** Текущий радиус стены (арена сужается, DODGEPOINT-34); 0 — полный круг карты. */
    arenaRadius?: number;
    participants?: BattleParticipantView[];
    weaponPickups?: WeaponPickupView[];
};

/**
 * Снимок битвы, полученный от сервера. Бот ничего не рассчитывает
 * в мире — он только выбирает намерение по снимку.
 */
export class BattleEntity {
    constructor(
        readonly id: BattleId,
        readonly status: BattleStatus,
        readonly playerIds: ProfileId[],
        readonly mapWidth: number,
        readonly mapHeight: number,
        readonly participants: BattleParticipantView[],
        readonly arenaRadius: number = 0,
        readonly weaponPickups: WeaponPickupView[] = [],
    ) {
    }

    static create(props: BattleEntityProps): BattleEntity {
        return new BattleEntity(
            props.id,
            props.status ?? new BattleStatus(BattleStatusEnum.Created),
            props.playerIds ?? [],
            props.mapWidth ?? 0,
            props.mapHeight ?? 0,
            props.participants ?? [],
            props.arenaRadius ?? 0,
            props.weaponPickups ?? [],
        );
    }

    is(status: BattleStatusEnum): boolean {
        return this.status.value === status;
    }

    isTerminal(): boolean {
        return this.is(BattleStatusEnum.Finished) || this.is(BattleStatusEnum.Cancelled);
    }

    includes(profileId: ProfileId): boolean {
        return this.playerIds.some(id => id.equals(profileId));
    }

    participant(profileId: ProfileId): BattleParticipantView | null {
        return this.participants.find(p => p.id.equals(profileId)) ?? null;
    }
}

export default BattleEntity;
