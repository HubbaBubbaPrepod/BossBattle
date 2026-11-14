CREATE TABLE "streamer_page_revisions" (
	"streamer_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"state" text NOT NULL,
	"document" jsonb NOT NULL,
	"source_revision" integer,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "streamer_page_revisions_streamer_id_revision_pk" PRIMARY KEY("streamer_id","revision"),
	CONSTRAINT "streamer_page_revisions_revision_check" CHECK ("streamer_page_revisions"."revision" > 0),
	CONSTRAINT "streamer_page_revisions_state_check" CHECK ("streamer_page_revisions"."state" in ('draft', 'published')),
	CONSTRAINT "streamer_page_revisions_publish_state_check" CHECK (("streamer_page_revisions"."state" = 'published' and "streamer_page_revisions"."published_at" is not null) or ("streamer_page_revisions"."state" = 'draft' and "streamer_page_revisions"."published_at" is null))
);
--> statement-breakpoint
CREATE TABLE "streamer_page_settings" (
	"streamer_id" uuid PRIMARY KEY NOT NULL,
	"draft_revision" integer DEFAULT 1 NOT NULL,
	"published_revision" integer,
	"version" bigint DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "streamer_page_settings_draft_revision_check" CHECK ("streamer_page_settings"."draft_revision" > 0),
	CONSTRAINT "streamer_page_settings_published_revision_check" CHECK ("streamer_page_settings"."published_revision" is null or "streamer_page_settings"."published_revision" > 0)
);
--> statement-breakpoint
ALTER TABLE "streamer_page_revisions" ADD CONSTRAINT "streamer_page_revisions_streamer_id_streamer_page_settings_streamer_id_fk" FOREIGN KEY ("streamer_id") REFERENCES "public"."streamer_page_settings"("streamer_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "streamer_page_settings" ADD CONSTRAINT "streamer_page_settings_streamer_id_streamers_id_fk" FOREIGN KEY ("streamer_id") REFERENCES "public"."streamers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "streamer_page_revisions_state_idx" ON "streamer_page_revisions" USING btree ("streamer_id","state","revision");