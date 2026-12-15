/** Бот в базе (TASK-50): устройство для anonymousSignIn и профиль, если уже известен. */
export type BotIdentity = {
    /** UUID устройства — deviceId для anonymousSignIn. */
    id: string;
    profileId: string | null;
};

/**
 * Боты бот-сервиса (TASK-50). Бот занят, пока у него живая аренда: её берёт экземпляр
 * сервиса (owner) и продлевает, пока бот поднят. Упавший экземпляр аренду не продлевает —
 * через leaseTtl бот снова свободен.
 */
export interface BotIdentityRepository {
    /**
     * Взять свободного бота (давно созданные — первыми) в аренду на leaseTtl секунд.
     * Атомарно: два экземпляра/запроса одного бота не получат. null — свободных нет.
     */
    claim(owner: string, leaseTtl: number): Promise<BotIdentity | null>;

    /** Новый бот (новый UUID), сразу в аренде у owner. */
    create(owner: string, leaseTtl: number): Promise<BotIdentity>;

    /** Продлить аренду ботов owner. */
    extend(owner: string, ids: string[], leaseTtl: number): Promise<void>;

    /** Освободить бота (только если он в аренде у owner). */
    release(owner: string, id: string): Promise<void>;

    /** Запомнить профиль бота. */
    setProfileId(id: string, profileId: string): Promise<void>;
}
