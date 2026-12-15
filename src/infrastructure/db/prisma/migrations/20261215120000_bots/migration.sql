-- TASK-50: боты по требованию — устройство (deviceId), профиль и аренда экземпляром сервиса
CREATE TABLE "bots" (
    "id" TEXT NOT NULL,
    "profile_id" TEXT,
    "claimed_by" TEXT,
    "claimed_until" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bots_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "bots_claimed_until_idx" ON "bots"("claimed_until");
