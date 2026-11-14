CREATE TABLE "streamer_damage_profiles" (
	"streamer_id" uuid PRIMARY KEY NOT NULL,
	"damage_profile_id" uuid NOT NULL,
	"version" bigint DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "streamer_damage_profiles_version_check" CHECK ("streamer_damage_profiles"."version" > 0)
);
--> statement-breakpoint
ALTER TABLE "streamer_damage_profiles" ADD CONSTRAINT "streamer_damage_profiles_streamer_id_streamers_id_fk" FOREIGN KEY ("streamer_id") REFERENCES "public"."streamers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "streamer_damage_profiles" ADD CONSTRAINT "streamer_damage_profiles_damage_profile_id_damage_profiles_id_fk" FOREIGN KEY ("damage_profile_id") REFERENCES "public"."damage_profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
INSERT INTO "streamer_damage_profiles" (
	"streamer_id",
	"damage_profile_id",
	"version",
	"created_at",
	"updated_at"
)
SELECT DISTINCT ON (profile."streamer_id")
	profile."streamer_id",
	profile."id",
	1,
	now(),
	now()
FROM "damage_profiles" profile
LEFT JOIN "boss_templates" boss
	ON boss."damage_profile_id" = profile."id"
LEFT JOIN "battles" battle
	ON battle."boss_template_id" = boss."id"
	AND battle."status" IN ('preparing', 'active')
WHERE profile."status" = 'enabled'
ORDER BY
	profile."streamer_id",
	CASE WHEN battle."id" IS NULL THEN 1 ELSE 0 END,
	CASE WHEN boss."id" IS NULL THEN 1 ELSE 0 END,
	boss."display_order" NULLS LAST,
	boss."created_at" NULLS LAST,
	profile."created_at",
	profile."id";--> statement-breakpoint
CREATE UNIQUE INDEX "streamer_damage_profiles_profile_unique" ON "streamer_damage_profiles" USING btree ("damage_profile_id");
