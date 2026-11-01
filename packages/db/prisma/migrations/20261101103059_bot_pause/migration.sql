-- CreateTable
CREATE TABLE "public"."bot_pause" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "paused_by_email" TEXT NOT NULL,
    "paused_by_slack_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "bot_pause_pkey" PRIMARY KEY ("id")
);
