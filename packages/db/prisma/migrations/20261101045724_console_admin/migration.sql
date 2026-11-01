-- CreateTable
CREATE TABLE "public"."console_audit_entries" (
    "id" SERIAL NOT NULL,
    "actor_email" TEXT NOT NULL,
    "actor_slack_user_id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "message" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "console_audit_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "console_audit_entries_created_at_idx" ON "public"."console_audit_entries"("created_at");

-- CreateIndex
CREATE INDEX "message_deliveries_tracking_id_created_at_idx" ON "public"."message_deliveries"("tracking_id", "created_at");

-- CreateIndex
CREATE INDEX "message_deliveries_created_at_idx" ON "public"."message_deliveries"("created_at");

-- AddForeignKey
ALTER TABLE "public"."message_deliveries" ADD CONSTRAINT "message_deliveries_tracking_id_fkey" FOREIGN KEY ("tracking_id") REFERENCES "public"."pr_trackings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
