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
 * Снимок битвы от сервера (приходит, когда BattleStart бота принят):
 *  - STARTED — снимок запоминается, по нему пилот выбирает намерения; если карты
 *    арены ещё нет, она запрашивается; если бот выбыл, через rejoinDelay он
 *    возвращается в ту же арену;
 *  - FINISHED / CANCELLED — битва забывается; так же — битва, которой нет
 *    в matchmaking (вход ответил NotFound, TASK-36).
 * Битву без людей завершает matchmaking через engine (TASK-32) — бот видит FINISHED.
 * После своего выхода (BattleDepartureUseCase) снимки битвы
 * бот игнорирует.
 */
export class BattleUpdatedUseCase implements BattleUpdtedUseCaseInterface {
    constructor(
        private readonly profileService: ProfileService,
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

        // Битвы нет в matchmaking (TASK-36): осталась только в engine — бот её бросает,
        // иначе выбывший бот снова и снова пытался бы вернуться.
        if (battle.isTerminal() || this.connectToBattle.isGone(battle.id.value)) {
            this.registry.remove(battle.id.value);
            this.pilot.forget(battle.id.value);
            this.connectToBattle.forget(battle.id.value);
            return;
        }

        if (battle.is(BattleStatusEnum.Started)) {
            if (this.registry.isLeaveRequested(battle.id.value)) {
                return;
            }

            this.registry.update(battle);
            void this.connectToBattle.ensureMap(battle.id.value);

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

        // Попытка входа ещё идёт (TASK-84): снимки с выбывшим ботом приходят, пока
        // BattleStart не принят, — второй вход удвоил бы запросы.
        if (this.connectToBattle.isJoining(battleId.value)) {
            return;
        }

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
