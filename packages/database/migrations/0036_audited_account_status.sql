ALTER TABLE "streamers" ADD COLUMN "account_status_version" bigint DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "streamers" ADD CONSTRAINT "streamers_account_status_version_check" CHECK ("account_status_version" >= 0);
--> statement-breakpoint
CREATE TABLE "service_user_status_audit" (
  "id" uuid PRIMARY KEY NOT NULL,
  "actor_account_id" uuid NOT NULL,
  "target_account_id" uuid NOT NULL,
  "previous_status" text NOT NULL,
  "next_status" text NOT NULL,
  "previous_version" bigint NOT NULL,
  "next_version" bigint NOT NULL,
  "reason" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "service_user_status_audit_version_check" CHECK ("previous_version" >= 0 AND "next_version" = "previous_version" + 1),
  CONSTRAINT "service_user_status_audit_status_check" CHECK ("previous_status" IN ('active', 'restricted', 'suspended', 'closed') AND "next_status" IN ('active', 'suspended') AND "previous_status" <> "next_status"),
  CONSTRAINT "service_user_status_audit_reason_check" CHECK (char_length("reason") BETWEEN 1 AND 1000)
);
--> statement-breakpoint
CREATE INDEX "service_user_status_audit_created_idx" ON "service_user_status_audit" ("created_at", "id");
--> statement-breakpoint
CREATE INDEX "service_user_status_audit_target_idx" ON "service_user_status_audit" ("target_account_id", "created_at", "id");
