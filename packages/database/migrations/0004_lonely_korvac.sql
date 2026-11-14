CREATE TABLE "overlay_access_keys" (
	"id" uuid PRIMARY KEY NOT NULL,
	"streamer_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"token_hash" char(64) NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"rotated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "overlay_access_keys_kind_check" CHECK ("overlay_access_keys"."kind" in ('boss-bar', 'leaderboard')),
	CONSTRAINT "overlay_access_keys_status_check" CHECK ("overlay_access_keys"."status" in ('active', 'revoked', 'rotated'))
);
--> statement-breakpoint
ALTER TABLE "outbox_events" ADD COLUMN "streamer_id" uuid;--> statement-breakpoint
UPDATE "outbox_events"
SET "streamer_id" = "battles"."streamer_id"
FROM "battles"
WHERE "outbox_events"."aggregate_type" = 'battle'
	AND "outbox_events"."aggregate_id" = "battles"."id";--> statement-breakpoint
DO $$
BEGIN
	IF EXISTS (SELECT 1 FROM "outbox_events" WHERE "streamer_id" IS NULL) THEN
		RAISE EXCEPTION 'Cannot backfill streamer_id for every outbox event';
	END IF;
END $$;--> statement-breakpoint
ALTER TABLE "outbox_events" ALTER COLUMN "streamer_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "overlay_access_keys" ADD CONSTRAINT "overlay_access_keys_streamer_id_streamers_id_fk" FOREIGN KEY ("streamer_id") REFERENCES "public"."streamers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "overlay_access_keys_token_hash_unique" ON "overlay_access_keys" USING btree ("token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "overlay_access_keys_one_active_kind_unique" ON "overlay_access_keys" USING btree ("streamer_id","kind") WHERE "overlay_access_keys"."status" = 'active';--> statement-breakpoint
CREATE INDEX "overlay_access_keys_streamer_idx" ON "overlay_access_keys" USING btree ("streamer_id","kind");--> statement-breakpoint
ALTER TABLE "outbox_events" ADD CONSTRAINT "outbox_events_streamer_id_streamers_id_fk" FOREIGN KEY ("streamer_id") REFERENCES "public"."streamers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outbox_events_streamer_idx" ON "outbox_events" USING btree ("streamer_id","created_at");
