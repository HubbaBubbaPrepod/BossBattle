CREATE TABLE "external_identities" (
	"id" uuid PRIMARY KEY NOT NULL,
	"streamer_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"provider_subject" text NOT NULL,
	"provider_login" text,
	"provider_display_name" text NOT NULL,
	"email" text,
	"avatar_url" text,
	"last_authenticated_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "external_identities_provider_check" CHECK ("external_identities"."provider" in ('google', 'vk', 'twitch'))
);
--> statement-breakpoint
ALTER TABLE "streamers" ALTER COLUMN "twitch_broadcaster_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "streamers" ALTER COLUMN "twitch_login" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "streamers" ALTER COLUMN "twitch_display_name" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "oauth_states" ADD COLUMN "provider" text DEFAULT 'twitch' NOT NULL;--> statement-breakpoint
ALTER TABLE "oauth_states" ADD COLUMN "action" text DEFAULT 'login' NOT NULL;--> statement-breakpoint
ALTER TABLE "oauth_states" ADD COLUMN "streamer_id" uuid;--> statement-breakpoint
ALTER TABLE "oauth_states" ADD COLUMN "code_verifier" text;--> statement-breakpoint
ALTER TABLE "streamers" ADD COLUMN "display_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
UPDATE "streamers"
SET "display_name" = "twitch_display_name"
WHERE "twitch_display_name" IS NOT NULL;--> statement-breakpoint
INSERT INTO "external_identities" (
	"id",
	"streamer_id",
	"provider",
	"provider_subject",
	"provider_login",
	"provider_display_name",
	"avatar_url",
	"last_authenticated_at",
	"created_at",
	"updated_at"
)
SELECT
	"id",
	"id",
	'twitch',
	"twitch_broadcaster_id",
	"twitch_login",
	"twitch_display_name",
	"twitch_avatar_url",
	now(),
	now(),
	now()
FROM "streamers"
WHERE "twitch_broadcaster_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "external_identities" ADD CONSTRAINT "external_identities_streamer_id_streamers_id_fk" FOREIGN KEY ("streamer_id") REFERENCES "public"."streamers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "external_identities_provider_subject_unique" ON "external_identities" USING btree ("provider","provider_subject");--> statement-breakpoint
CREATE UNIQUE INDEX "external_identities_streamer_provider_unique" ON "external_identities" USING btree ("streamer_id","provider");--> statement-breakpoint
CREATE INDEX "external_identities_streamer_idx" ON "external_identities" USING btree ("streamer_id");--> statement-breakpoint
ALTER TABLE "oauth_states" ADD CONSTRAINT "oauth_states_streamer_id_streamers_id_fk" FOREIGN KEY ("streamer_id") REFERENCES "public"."streamers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_states" ADD CONSTRAINT "oauth_states_provider_check" CHECK ("oauth_states"."provider" in ('google', 'vk', 'twitch'));--> statement-breakpoint
ALTER TABLE "oauth_states" ADD CONSTRAINT "oauth_states_action_check" CHECK ("oauth_states"."action" in ('login', 'link'));
