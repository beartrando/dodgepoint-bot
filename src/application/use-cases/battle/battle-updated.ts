import * as streamingProto from "../../../contracts/proto/streaming";
import JobService from "../../../infrastructure/job/service";
import ProfileService from "../../../infrastructure/profile/service";
import BattleUpdtedUseCaseInterface from "../../../infrastructure/websocket/handlers/battle-updted-use-case-interface";
import BattleEntity from "../../../domain/battle/battle.entity";
import BattleStatusEnum from "../../../domain/battle/enums/battle-status.enum";
import ParticipantStateEnum from "../../../domain/battle/enums/participant-state.enum";
import BotBattlesRegistry from "../../battle/bot-battles.registry";
import BotPilot from "../../../domain/battle/services/bot-pilot";
import ConnectToBattleUseCase from "./connect-to-battle";

/** Отложенный запуск: в проде — setTimeout, в тестах — ручной. */
export type DelayScheduler = (callback: () => void, delayMs: number) => void;

const defaultScheduler: DelayScheduler = (callback, delayMs) => {
    setTimeout(callback, delayMs);
};

/**
 * Снимок битвы от сервера:
 *  - READY — бот один раз подтверждает старт;
 *  - STARTED — снимок запоминается, по нему пилот выбирает намерения;
 *    если бот выбыл (или ушёл), через rejoinDelay он возвращается в ту же арену;
 *  - FINISHED / CANCELLED — битва забывается.
 */
export class BattleUpdatedUseCase implements BattleUpdtedUseCaseInterface {
    constructor(
        private readonly profileService: ProfileService,
        private readonly jobService: JobService,
        private readonly websocketSendEventTopic: string,
        private readonly registry: BotBattlesRegistry,
        private readonly pilot: BotPilot,
        private readonly connectToBattle: ConnectToBattleUseCase,
        /** Задержка возврата выбывшего бота, с. */
        private readonly rejoinDelay: number,
        private readonly schedule: DelayScheduler = defaultScheduler,
    ) {
    }

    async execute(battle: BattleEntity): Promise<void> {
        const profile = await this.profileService.fetchProfile();

        if (!battle.includes(profile.id)) {
            return;
        }

        if (battle.isTerminal()) {
            this.registry.remove(battle.id.value);
            this.pilot.forget(battle.id.value);
            return;
        }

        if (battle.is(BattleStatusEnum.Ready)) {
            if (this.registry.markStartRequested(battle.id.value)) {
                const request = streamingProto.BattleRequest.create({
                    start: {battleId: battle.id.value},
                });

                await this.jobService.enqueue(this.websocketSendEventTopic, request);
            }

            return;
        }

        if (battle.is(BattleStatusEnum.Started)) {
            this.registry.update(battle);

            const me = battle.participant(profile.id);

            if (me && me.state !== ParticipantStateEnum.Active) {
                this.scheduleRejoin(battle);
            }
        }
    }

    /**
     * Возврат в ту же арену через rejoinDelay. Пока возврат запланирован, повторно
     * не планируется; если вход не удался, следующий снимок с выбывшим ботом
     * запланирует новую попытку.
     */
    private scheduleRejoin(battle: BattleEntity): void {
        const battleId = battle.id;

        if (!this.registry.markRejoinScheduled(battleId.value)) {
            return;
        }

        this.pilot.forget(battleId.value);

        this.schedule(() => {
            if (!this.registry.isRejoinScheduled(battleId.value)) {
                return; // битва завершилась, пока бот ждал
            }

            this.registry.clearRejoin(battleId.value);
            void this.connectToBattle.execute(battleId);
        }, this.rejoinDelay * 1000);
    }
}

export default BattleUpdatedUseCase;
