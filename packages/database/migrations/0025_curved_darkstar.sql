CREATE TABLE "leaderboard_widget_settings" (
	"streamer_id" uuid PRIMARY KEY NOT NULL,
	"document" jsonb NOT NULL,
	"version" bigint DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "leaderboard_widget_settings_version_check" CHECK ("leaderboard_widget_settings"."version" > 0)
);
--> statement-breakpoint
ALTER TABLE "leaderboard_widget_settings" ADD CONSTRAINT "leaderboard_widget_settings_streamer_id_streamers_id_fk" FOREIGN KEY ("streamer_id") REFERENCES "public"."streamers"("id") ON DELETE cascade ON UPDATE no action;