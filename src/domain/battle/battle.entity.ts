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
};

export type BattleEntityProps = {
    id: BattleId;
    status?: BattleStatus;
    playerIds?: ProfileId[];
    mapWidth?: number;
    mapHeight?: number;
    participants?: BattleParticipantView[];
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

    /**
     * Был ли в битве кто-то, кроме profileId (в любом состоянии). Принятые, но ещё
     * не подключившиеся игроки в снимке не видны; не подключившийся за startTimeout
     * появляется в снимке как LEFT.
     */
    hasOtherParticipants(profileId: ProfileId): boolean {
        return this.participants.some(p => !p.id.equals(profileId));
    }

    /** Есть ли в битве активные участники, кроме profileId. Бот от игрока не отличим. */
    hasOtherActiveParticipants(profileId: ProfileId): boolean {
        return this.participants.some(p => p.state === ParticipantStateEnum.Active && !p.id.equals(profileId));
    }
}

export default BattleEntity;
