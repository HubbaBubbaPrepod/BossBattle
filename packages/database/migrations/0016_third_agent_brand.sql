CREATE TABLE "community_bosses" (
	"id" uuid PRIMARY KEY NOT NULL,
	"author_streamer_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"base_maximum_hp" bigint NOT NULL,
	"progression_policy" jsonb NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"moderation_note" text,
	"submitted_at" timestamp with time zone,
	"reviewed_at" timestamp with time zone,
	"published_at" timestamp with time zone,
	"reviewed_by_streamer_id" uuid,
	"version" bigint DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_bosses_base_maximum_hp_check" CHECK ("community_bosses"."base_maximum_hp" > 0),
	CONSTRAINT "community_bosses_status_check" CHECK ("community_bosses"."status" in ('draft', 'pending', 'approved', 'rejected')),
	CONSTRAINT "community_bosses_moderation_state_check" CHECK (
        ("community_bosses"."status" = 'draft' and "community_bosses"."submitted_at" is null and "community_bosses"."reviewed_at" is null and "community_bosses"."published_at" is null)
        or ("community_bosses"."status" = 'pending' and "community_bosses"."submitted_at" is not null and "community_bosses"."reviewed_at" is null and "community_bosses"."published_at" is null)
        or ("community_bosses"."status" = 'approved' and "community_bosses"."submitted_at" is not null and "community_bosses"."reviewed_at" is not null and "community_bosses"."published_at" is not null)
        or ("community_bosses"."status" = 'rejected' and "community_bosses"."submitted_at" is not null and "community_bosses"."reviewed_at" is not null and "community_bosses"."published_at" is null)
      )
);
--> statement-breakpoint
ALTER TABLE "community_bosses" ADD CONSTRAINT "community_bosses_author_streamer_id_streamers_id_fk" FOREIGN KEY ("author_streamer_id") REFERENCES "public"."streamers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_bosses" ADD CONSTRAINT "community_bosses_reviewed_by_streamer_id_streamers_id_fk" FOREIGN KEY ("reviewed_by_streamer_id") REFERENCES "public"."streamers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "community_bosses_catalog_idx" ON "community_bosses" USING btree ("status","published_at","id");--> statement-breakpoint
CREATE INDEX "community_bosses_author_status_idx" ON "community_bosses" USING btree ("author_streamer_id","status","updated_at");