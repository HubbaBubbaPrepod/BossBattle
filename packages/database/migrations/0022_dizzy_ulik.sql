CREATE TABLE "alert_widget_settings" (
	"streamer_id" uuid PRIMARY KEY NOT NULL,
	"document" jsonb NOT NULL,
	"version" bigint DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "alert_widget_settings_version_check" CHECK ("alert_widget_settings"."version" > 0)
);
--> statement-breakpoint
ALTER TABLE "alert_widget_settings" ADD CONSTRAINT "alert_widget_settings_streamer_id_streamers_id_fk" FOREIGN KEY ("streamer_id") REFERENCES "public"."streamers"("id") ON DELETE cascade ON UPDATE no action;