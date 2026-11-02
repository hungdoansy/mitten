-- CreateEnum
CREATE TYPE "public"."slack_user_kind" AS ENUM ('MEMBER', 'GUEST', 'EXTERNAL');

-- CreateEnum
CREATE TYPE "public"."user_activity_kind" AS ENUM ('TRACKED', 'UNTRACKED', 'REFUSED', 'LINKED', 'UNLINKED', 'COMMAND', 'SWITCH_CHANGED');

-- CreateTable
CREATE TABLE "public"."access_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "new_channels_on" BOOLEAN NOT NULL DEFAULT true,
    "shared_channels_on" BOOLEAN NOT NULL DEFAULT false,
    "members_may_track" BOOLEAN NOT NULL DEFAULT true,
    "guests_may_track" BOOLEAN NOT NULL DEFAULT false,
    "external_may_track" BOOLEAN NOT NULL DEFAULT false,
    "dm_admins_on_approval" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 0,
    "updated_by_email" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "access_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."slack_channels" (
    "channel_id" TEXT NOT NULL,
    "name" TEXT,
    "is_private" BOOLEAN NOT NULL DEFAULT false,
    "is_shared" BOOLEAN NOT NULL DEFAULT false,
    "enabled" BOOLEAN NOT NULL,
    "waiting" BOOLEAN NOT NULL DEFAULT false,
    "member_of_channel" BOOLEAN NOT NULL DEFAULT true,
    "enabled_by_email" TEXT,
    "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_activity_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "slack_channels_pkey" PRIMARY KEY ("channel_id")
);

-- CreateTable
CREATE TABLE "public"."slack_users" (
    "slack_user_id" TEXT NOT NULL,
    "team_id" TEXT,
    "name" TEXT,
    "avatar_url" TEXT,
    "kind" "public"."slack_user_kind" NOT NULL,
    "may_track" BOOLEAN,
    "may_track_by_email" TEXT,
    "may_track_at" TIMESTAMPTZ(6),
    "refused_at" TIMESTAMPTZ(6),
    "first_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_active_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "slack_users_pkey" PRIMARY KEY ("slack_user_id")
);

-- CreateTable
CREATE TABLE "public"."user_activities" (
    "id" SERIAL NOT NULL,
    "slack_user_id" TEXT NOT NULL,
    "kind" "public"."user_activity_kind" NOT NULL,
    "channel_id" TEXT,
    "pr_url" TEXT,
    "detail" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "user_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."console_admins" (
    "email" TEXT NOT NULL,
    "slack_user_id" TEXT NOT NULL,
    "last_seen_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "console_admins_pkey" PRIMARY KEY ("email")
);

-- CreateIndex
CREATE INDEX "slack_users_last_active_at_idx" ON "public"."slack_users"("last_active_at");

-- CreateIndex
CREATE INDEX "user_activities_slack_user_id_created_at_idx" ON "public"."user_activities"("slack_user_id", "created_at");

-- CreateIndex
CREATE INDEX "user_activities_created_at_idx" ON "public"."user_activities"("created_at");

-- AddForeignKey
ALTER TABLE "public"."user_activities" ADD CONSTRAINT "user_activities_slack_user_id_fkey" FOREIGN KEY ("slack_user_id") REFERENCES "public"."slack_users"("slack_user_id") ON DELETE CASCADE ON UPDATE CASCADE;
