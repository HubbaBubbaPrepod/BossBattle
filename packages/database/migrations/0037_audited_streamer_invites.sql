CREATE TABLE "service_invite_audit" (
  "id" uuid PRIMARY KEY NOT NULL,
  "actor_account_id" uuid NOT NULL,
  "invite_id" uuid NOT NULL,
  "action" text NOT NULL,
  "reason" text NOT NULL,
  "expires_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "service_invite_audit_action_check" CHECK ("action" IN ('created', 'revoked')),
  CONSTRAINT "service_invite_audit_reason_check" CHECK (char_length("reason") BETWEEN 1 AND 1000)
);
--> statement-breakpoint
CREATE INDEX "service_invite_audit_invite_idx" ON "service_invite_audit" ("invite_id", "created_at", "id");
--> statement-breakpoint
CREATE INDEX "service_invite_audit_created_idx" ON "service_invite_audit" ("created_at", "id");
