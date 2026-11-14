CREATE TABLE "channel_point_damage_rules" (
	"id" uuid PRIMARY KEY NOT NULL,
	"damage_profile_id" uuid NOT NULL,
	"twitch_reward_id" text,
	"cost" bigint NOT NULL,
	"damage" bigint NOT NULL,
	"managed_title" text NOT NULL,
	"sync_status" text DEFAULT 'pending' NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "channel_point_damage_rules_values_check" CHECK ("channel_point_damage_rules"."cost" > 0 and "channel_point_damage_rules"."damage" >= 0),
	CONSTRAINT "channel_point_damage_rules_sync_status_check" CHECK ("channel_point_damage_rules"."sync_status" in ('pending', 'synced', 'drifted', 'missing', 'error'))
);
--> statement-breakpoint
CREATE TABLE "donation_damage_bands" (
	"id" uuid PRIMARY KEY NOT NULL,
	"damage_profile_id" uuid NOT NULL,
	"currency" char(3) NOT NULL,
	"minimum_amount_minor" bigint NOT NULL,
	"maximum_amount_minor" bigint,
	"damage" bigint NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "donation_damage_bands_values_check" CHECK ("donation_damage_bands"."minimum_amount_minor" >= 0 and "donation_damage_bands"."damage" >= 0 and ("donation_damage_bands"."maximum_amount_minor" is null or "donation_damage_bands"."maximum_amount_minor" > "donation_damage_bands"."minimum_amount_minor"))
);
--> statement-breakpoint
ALTER TABLE "channel_point_damage_rules" ADD CONSTRAINT "channel_point_damage_rules_damage_profile_id_damage_profiles_id_fk" FOREIGN KEY ("damage_profile_id") REFERENCES "public"."damage_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_damage_bands" ADD CONSTRAINT "donation_damage_bands_damage_profile_id_damage_profiles_id_fk" FOREIGN KEY ("damage_profile_id") REFERENCES "public"."damage_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "channel_point_damage_rules_profile_cost_unique" ON "channel_point_damage_rules" USING btree ("damage_profile_id","cost");--> statement-breakpoint
CREATE UNIQUE INDEX "channel_point_damage_rules_reward_unique" ON "channel_point_damage_rules" USING btree ("twitch_reward_id") WHERE "channel_point_damage_rules"."twitch_reward_id" is not null;--> statement-breakpoint
CREATE INDEX "channel_point_damage_rules_profile_order_idx" ON "channel_point_damage_rules" USING btree ("damage_profile_id","display_order");--> statement-breakpoint
CREATE UNIQUE INDEX "donation_damage_bands_profile_currency_min_unique" ON "donation_damage_bands" USING btree ("damage_profile_id","currency","minimum_amount_minor");--> statement-breakpoint
CREATE INDEX "donation_damage_bands_profile_order_idx" ON "donation_damage_bands" USING btree ("damage_profile_id","currency","display_order");