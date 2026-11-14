CREATE TABLE "boss_bar_template_revisions" (
	"template_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"state" text NOT NULL,
	"document" jsonb NOT NULL,
	"source_revision" integer,
	"created_by_streamer_id" uuid NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "boss_bar_template_revisions_template_id_revision_pk" PRIMARY KEY("template_id","revision"),
	CONSTRAINT "boss_bar_template_revisions_revision_check" CHECK ("boss_bar_template_revisions"."revision" > 0),
	CONSTRAINT "boss_bar_template_revisions_state_check" CHECK ("boss_bar_template_revisions"."state" in ('draft', 'published')),
	CONSTRAINT "boss_bar_template_revisions_publish_state_check" CHECK (("boss_bar_template_revisions"."state" = 'published' and "boss_bar_template_revisions"."published_at" is not null) or ("boss_bar_template_revisions"."state" = 'draft' and "boss_bar_template_revisions"."published_at" is null))
);
--> statement-breakpoint
CREATE TABLE "boss_bar_templates" (
	"id" uuid PRIMARY KEY NOT NULL,
	"streamer_id" uuid NOT NULL,
	"name" text NOT NULL,
	"source_preset_id" text,
	"draft_revision" integer DEFAULT 1 NOT NULL,
	"published_revision" integer,
	"status" text DEFAULT 'active' NOT NULL,
	"archived_at" timestamp with time zone,
	"version" bigint DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "boss_bar_templates_draft_revision_check" CHECK ("boss_bar_templates"."draft_revision" > 0),
	CONSTRAINT "boss_bar_templates_published_revision_check" CHECK ("boss_bar_templates"."published_revision" is null or "boss_bar_templates"."published_revision" > 0),
	CONSTRAINT "boss_bar_templates_status_check" CHECK ("boss_bar_templates"."status" in ('active', 'archived'))
);
--> statement-breakpoint
ALTER TABLE "boss_templates" ADD COLUMN "boss_bar_template_id" uuid;--> statement-breakpoint
ALTER TABLE "boss_bar_template_revisions" ADD CONSTRAINT "boss_bar_template_revisions_template_id_boss_bar_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."boss_bar_templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "boss_bar_template_revisions" ADD CONSTRAINT "boss_bar_template_revisions_created_by_streamer_id_streamers_id_fk" FOREIGN KEY ("created_by_streamer_id") REFERENCES "public"."streamers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "boss_bar_templates" ADD CONSTRAINT "boss_bar_templates_streamer_id_streamers_id_fk" FOREIGN KEY ("streamer_id") REFERENCES "public"."streamers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "boss_bar_template_revisions_state_idx" ON "boss_bar_template_revisions" USING btree ("template_id","state","revision");--> statement-breakpoint
CREATE INDEX "boss_bar_templates_streamer_status_idx" ON "boss_bar_templates" USING btree ("streamer_id","status","created_at");--> statement-breakpoint
ALTER TABLE "boss_templates" ADD CONSTRAINT "boss_templates_boss_bar_template_id_boss_bar_templates_id_fk" FOREIGN KEY ("boss_bar_template_id") REFERENCES "public"."boss_bar_templates"("id") ON DELETE no action ON UPDATE no action;