CREATE TABLE "service_community_boss_audit" (
  "id" uuid PRIMARY KEY NOT NULL,
  "boss_id" uuid NOT NULL,
  "actor_account_id" uuid NOT NULL,
  "author_account_id" uuid NOT NULL,
  "decision" text NOT NULL,
  "note" text,
  "previous_version" bigint NOT NULL,
  "next_version" bigint NOT NULL,
  "submission" jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "service_community_boss_audit_decision_check" CHECK ("decision" IN ('approve', 'reject')),
  CONSTRAINT "service_community_boss_audit_version_check" CHECK ("previous_version" > 0 AND "next_version" = "previous_version" + 1),
  CONSTRAINT "service_community_boss_audit_note_check" CHECK (("note" IS NULL OR char_length("note") BETWEEN 1 AND 1000) AND ("decision" <> 'reject' OR "note" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "service_community_boss_audit_revision_idx" ON "service_community_boss_audit" ("boss_id", "previous_version");
