-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "public"."provider" AS ENUM ('GITHUB', 'GITLAB');

-- CreateEnum
CREATE TYPE "public"."pr_tracking_status" AS ENUM ('TRACKING', 'PAUSED', 'STOPPED');

-- CreateEnum
CREATE TYPE "public"."message_delivery_status" AS ENUM ('PENDING', 'DELIVERED', 'FAILED', 'RETRYING');

-- CreateTable
CREATE TABLE "public"."health_checks" (
    "id" SERIAL NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ok',
    "timestamp" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "health_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."account_links" (
    "id" SERIAL NOT NULL,
    "slack_user_id" TEXT NOT NULL,
    "slack_team_id" TEXT NOT NULL,
    "provider" "public"."provider" NOT NULL,
    "host" TEXT NOT NULL,
    "provider_user_id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "avatar_url" TEXT,
    "access_token" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "account_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."pr_trackings" (
    "id" SERIAL NOT NULL,
    "channel_id" TEXT NOT NULL,
    "channel_name" TEXT,
    "message_ts" TEXT,
    "thread_ts" TEXT,
    "provider" "public"."provider" NOT NULL,
    "host" TEXT NOT NULL,
    "repo_path" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "url" TEXT NOT NULL,
    "tracking_status" "public"."pr_tracking_status" NOT NULL DEFAULT 'TRACKING',
    "created_by_user_id" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "pr_trackings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."message_deliveries" (
    "id" SERIAL NOT NULL,
    "provider" "public"."provider" NOT NULL,
    "delivery_id" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "provider_event_id" TEXT NOT NULL,
    "tracking_id" INTEGER NOT NULL,
    "channel_id" TEXT NOT NULL,
    "thread_ts" TEXT,
    "slack_message_ts" TEXT,
    "delivery_status" "public"."message_delivery_status" NOT NULL DEFAULT 'PENDING',
    "error_message" TEXT,
    "retry_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "message_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "account_links_slack_user_id_provider_host_key" ON "public"."account_links"("slack_user_id", "provider", "host");

-- CreateIndex
CREATE UNIQUE INDEX "account_links_provider_host_provider_user_id_key" ON "public"."account_links"("provider", "host", "provider_user_id");

-- CreateIndex
CREATE INDEX "pr_trackings_provider_host_repo_path_number_tracking_status_idx" ON "public"."pr_trackings"("provider", "host", "repo_path", "number", "tracking_status");

-- CreateIndex
CREATE UNIQUE INDEX "pr_trackings_channel_id_message_ts_provider_host_repo_path__key" ON "public"."pr_trackings"("channel_id", "message_ts", "provider", "host", "repo_path", "number");

-- CreateIndex
CREATE UNIQUE INDEX "message_deliveries_provider_delivery_id_tracking_id_key" ON "public"."message_deliveries"("provider", "delivery_id", "tracking_id");

