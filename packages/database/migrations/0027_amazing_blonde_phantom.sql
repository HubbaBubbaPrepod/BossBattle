CREATE TABLE "viewer_boss_candidates" (
	"id" uuid PRIMARY KEY NOT NULL,
	"streamer_id" uuid NOT NULL,
	"source_battle_id" uuid NOT NULL,
	"participant_id" uuid,
	"twitch_user_id" text NOT NULL,
	"display_name_snapshot" text NOT NULL,
	"avatar_url_snapshot" text,
	"selection_rule" text NOT NULL,
	"score" bigint DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'proposed' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"selected_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "viewer_boss_candidates_rule_check" CHECK ("viewer_boss_candidates"."selection_rule" in ('top_damage', 'killing_blow', 'random_participant', 'random_active_chatter', 'manual')),
	CONSTRAINT "viewer_boss_candidates_status_check" CHECK ("viewer_boss_candidates"."status" in ('proposed', 'accepted', 'declined', 'expired', 'used')),
	CONSTRAINT "viewer_boss_candidates_score_check" CHECK ("viewer_boss_candidates"."score" >= 0)
);
--> statement-breakpoint
ALTER TABLE "viewer_boss_candidates" ADD CONSTRAINT "viewer_boss_candidates_streamer_id_streamers_id_fk" FOREIGN KEY ("streamer_id") REFERENCES "public"."streamers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "viewer_boss_candidates" ADD CONSTRAINT "viewer_boss_candidates_source_battle_id_battles_id_fk" FOREIGN KEY ("source_battle_id") REFERENCES "public"."battles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "viewer_boss_candidates" ADD CONSTRAINT "viewer_boss_candidates_participant_id_battle_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "public"."battle_participants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "viewer_boss_candidates_battle_rule_unique" ON "viewer_boss_candidates" USING btree ("source_battle_id","selection_rule") WHERE "viewer_boss_candidates"."selection_rule" <> 'manual';--> statement-breakpoint
CREATE UNIQUE INDEX "viewer_boss_candidates_one_accepted_unique" ON "viewer_boss_candidates" USING btree ("streamer_id") WHERE "viewer_boss_candidates"."status" = 'accepted';--> statement-breakpoint
CREATE INDEX "viewer_boss_candidates_battle_idx" ON "viewer_boss_candidates" USING btree ("source_battle_id");--> statement-breakpoint
CREATE INDEX "viewer_boss_candidates_streamer_status_idx" ON "viewer_boss_candidates" USING btree ("streamer_id","status");