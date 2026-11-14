CREATE TABLE "service_staff_audit" (
	"id" uuid PRIMARY KEY NOT NULL,
	"actor_account_id" uuid NOT NULL,
	"target_account_id" uuid NOT NULL,
	"previous_role" text,
	"next_role" text,
	"previous_version" bigint NOT NULL,
	"next_version" bigint NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_staff_audit_version_check" CHECK ("service_staff_audit"."previous_version" >= 0 and "service_staff_audit"."next_version" = "service_staff_audit"."previous_version" + 1),
	CONSTRAINT "service_staff_audit_reason_check" CHECK (char_length("service_staff_audit"."reason") between 1 and 1000)
);
--> statement-breakpoint
ALTER TABLE "account_access" ADD COLUMN "service_staff_version" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "service_staff_audit_created_at_idx" ON "service_staff_audit" USING btree ("created_at","id");