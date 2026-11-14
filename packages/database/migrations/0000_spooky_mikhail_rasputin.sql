CREATE TABLE "battle_participants" (
	"id" uuid PRIMARY KEY NOT NULL,
	"battle_id" uuid NOT NULL,
	"twitch_user_id" text NOT NULL,
	"display_name_snapshot" text NOT NULL,
	"avatar_url_snapshot" text,
	"effective_damage" bigint DEFAULT 0 NOT NULL,
	"attempted_damage" bigint DEFAULT 0 NOT NULL,
	"hit_count" integer DEFAULT 0 NOT NULL,
	"largest_hit" bigint DEFAULT 0 NOT NULL,
	"first_hit_at" timestamp with time zone,
	"last_hit_at" timestamp with time zone,
	"is_killing_blow" boolean DEFAULT false NOT NULL,
	"version" bigint DEFAULT 1 NOT NULL,
	CONSTRAINT "battle_participants_damage_check" CHECK ("battle_participants"."effective_damage" >= 0 and "battle_participants"."attempted_damage" >= 0)
);
--> statement-breakpoint
CREATE TABLE "battles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"streamer_id" uuid NOT NULL,
	"boss_template_id" uuid NOT NULL,
	"mode" text DEFAULT 'custom_boss' NOT NULL,
	"status" text NOT NULL,
	"level" integer NOT NULL,
	"maximum_hp" bigint NOT NULL,
	"current_hp" bigint NOT NULL,
	"boss_snapshot" jsonb NOT NULL,
	"damage_rules_snapshot" jsonb NOT NULL,
	"killing_participant_id" uuid,
	"started_at" timestamp with time zone NOT NULL,
	"defeated_at" timestamp with time zone,
	"stopped_at" timestamp with time zone,
	"version" bigint DEFAULT 1 NOT NULL,
	"realtime_sequence" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "battles_status_check" CHECK ("battles"."status" in ('active', 'defeated', 'stopped')),
	CONSTRAINT "battles_level_check" CHECK ("battles"."level" >= 1),
	CONSTRAINT "battles_maximum_hp_check" CHECK ("battles"."maximum_hp" > 0),
	CONSTRAINT "battles_current_hp_check" CHECK ("battles"."current_hp" >= 0 and "battles"."current_hp" <= "battles"."maximum_hp"),
	CONSTRAINT "battles_defeated_state_check" CHECK ("battles"."status" <> 'defeated' or ("battles"."current_hp" = 0 and "battles"."defeated_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "boss_level_advancements" (
	"battle_id" uuid PRIMARY KEY NOT NULL,
	"boss_template_id" uuid NOT NULL,
	"previous_level" integer NOT NULL,
	"next_level" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "boss_level_advancements_levels_check" CHECK ("boss_level_advancements"."previous_level" >= 1 and "boss_level_advancements"."next_level" = "boss_level_advancements"."previous_level" + 1)
);
--> statement-breakpoint
CREATE TABLE "boss_progress" (
	"boss_template_id" uuid PRIMARY KEY NOT NULL,
	"current_level" integer DEFAULT 1 NOT NULL,
	"defeated_count" integer DEFAULT 0 NOT NULL,
	"battle_count" integer DEFAULT 0 NOT NULL,
	"highest_level_reached" integer DEFAULT 1 NOT NULL,
	"lifetime_damage_received" bigint DEFAULT 0 NOT NULL,
	"last_battle_id" uuid,
	"last_battle_at" timestamp with time zone,
	"version" bigint DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "boss_progress_current_level_check" CHECK ("boss_progress"."current_level" >= 1),
	CONSTRAINT "boss_progress_defeated_count_check" CHECK ("boss_progress"."defeated_count" >= 0),
	CONSTRAINT "boss_progress_battle_count_check" CHECK ("boss_progress"."battle_count" >= 0),
	CONSTRAINT "boss_progress_highest_level_check" CHECK ("boss_progress"."highest_level_reached" >= "boss_progress"."current_level"),
	CONSTRAINT "boss_progress_lifetime_damage_check" CHECK ("boss_progress"."lifetime_damage_received" >= 0)
);
--> statement-breakpoint
CREATE TABLE "boss_templates" (
	"id" uuid PRIMARY KEY NOT NULL,
	"streamer_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"base_maximum_hp" bigint NOT NULL,
	"progression_policy" jsonb NOT NULL,
	"damage_profile_id" uuid NOT NULL,
	"status" text DEFAULT 'enabled' NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	"version" bigint DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "boss_templates_base_maximum_hp_check" CHECK ("boss_templates"."base_maximum_hp" > 0),
	CONSTRAINT "boss_templates_status_check" CHECK ("boss_templates"."status" in ('enabled', 'disabled', 'archived'))
);
--> statement-breakpoint
CREATE TABLE "damage_profiles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"streamer_id" uuid NOT NULL,
	"name" text NOT NULL,
	"default_currency" char(3) DEFAULT 'RUB' NOT NULL,
	"follow_damage" bigint DEFAULT 0 NOT NULL,
	"modifiers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'enabled' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"version" bigint DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "damage_profiles_follow_damage_check" CHECK ("damage_profiles"."follow_damage" >= 0),
	CONSTRAINT "damage_profiles_status_check" CHECK ("damage_profiles"."status" in ('enabled', 'disabled', 'archived'))
);
--> statement-breakpoint
CREATE TABLE "hits" (
	"id" uuid PRIMARY KEY NOT NULL,
	"battle_id" uuid NOT NULL,
	"sequence" bigint NOT NULL,
	"inbound_event_id" uuid NOT NULL,
	"participant_id" uuid NOT NULL,
	"source" text NOT NULL,
	"attempted_damage" bigint NOT NULL,
	"effective_damage" bigint NOT NULL,
	"overkill_damage" bigint NOT NULL,
	"hp_before" bigint NOT NULL,
	"hp_after" bigint NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"applied_at" timestamp with time zone NOT NULL,
	CONSTRAINT "hits_damage_check" CHECK ("hits"."attempted_damage" >= 0 and "hits"."effective_damage" >= 0 and "hits"."overkill_damage" >= 0),
	CONSTRAINT "hits_hp_check" CHECK ("hits"."hp_before" >= "hits"."hp_after" and "hits"."hp_after" >= 0 and "hits"."effective_damage" = "hits"."hp_before" - "hits"."hp_after" and "hits"."overkill_damage" = "hits"."attempted_damage" - "hits"."effective_damage")
);
--> statement-breakpoint
CREATE TABLE "inbound_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"provider_event_id" text NOT NULL,
	"provider_event_type" text NOT NULL,
	"streamer_id" uuid,
	"occurred_at" timestamp with time zone,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"raw_payload" jsonb NOT NULL,
	"processing_status" text DEFAULT 'pending' NOT NULL,
	"processing_outcome" text,
	"related_hit_id" uuid,
	"processed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "outbox_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"aggregate_type" text NOT NULL,
	"aggregate_id" uuid NOT NULL,
	"aggregate_version" bigint NOT NULL,
	"event_type" text NOT NULL,
	"schema_version" integer NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone,
	"attempt_count" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "streamers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"twitch_broadcaster_id" text NOT NULL,
	"twitch_login" text NOT NULL,
	"twitch_display_name" text NOT NULL,
	"twitch_avatar_url" text,
	"public_slug" text NOT NULL,
	"locale" text DEFAULT 'ru' NOT NULL,
	"time_zone" text DEFAULT 'UTC' NOT NULL,
	"account_status" text DEFAULT 'active' NOT NULL,
	"default_currency" char(3) DEFAULT 'RUB' NOT NULL,
	"version" bigint DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "streamers_account_status_check" CHECK ("streamers"."account_status" in ('active', 'restricted', 'suspended', 'closed'))
);
--> statement-breakpoint
CREATE TABLE "subscription_damage_rules" (
	"damage_profile_id" uuid NOT NULL,
	"source" text NOT NULL,
	"tier" text NOT NULL,
	"damage" bigint NOT NULL,
	CONSTRAINT "subscription_damage_rules_damage_profile_id_source_tier_pk" PRIMARY KEY("damage_profile_id","source","tier"),
	CONSTRAINT "subscription_damage_rules_source_check" CHECK ("subscription_damage_rules"."source" in ('subscription', 'resubscription', 'gift_subscription')),
	CONSTRAINT "subscription_damage_rules_tier_check" CHECK ("subscription_damage_rules"."tier" in ('tier1', 'tier2', 'tier3')),
	CONSTRAINT "subscription_damage_rules_damage_check" CHECK ("subscription_damage_rules"."damage" >= 0)
);
--> statement-breakpoint
ALTER TABLE "battle_participants" ADD CONSTRAINT "battle_participants_battle_id_battles_id_fk" FOREIGN KEY ("battle_id") REFERENCES "public"."battles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "battles" ADD CONSTRAINT "battles_streamer_id_streamers_id_fk" FOREIGN KEY ("streamer_id") REFERENCES "public"."streamers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "battles" ADD CONSTRAINT "battles_boss_template_id_boss_templates_id_fk" FOREIGN KEY ("boss_template_id") REFERENCES "public"."boss_templates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "boss_level_advancements" ADD CONSTRAINT "boss_level_advancements_battle_id_battles_id_fk" FOREIGN KEY ("battle_id") REFERENCES "public"."battles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "boss_level_advancements" ADD CONSTRAINT "boss_level_advancements_boss_template_id_boss_templates_id_fk" FOREIGN KEY ("boss_template_id") REFERENCES "public"."boss_templates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "boss_progress" ADD CONSTRAINT "boss_progress_boss_template_id_boss_templates_id_fk" FOREIGN KEY ("boss_template_id") REFERENCES "public"."boss_templates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "boss_templates" ADD CONSTRAINT "boss_templates_streamer_id_streamers_id_fk" FOREIGN KEY ("streamer_id") REFERENCES "public"."streamers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "boss_templates" ADD CONSTRAINT "boss_templates_damage_profile_id_damage_profiles_id_fk" FOREIGN KEY ("damage_profile_id") REFERENCES "public"."damage_profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "damage_profiles" ADD CONSTRAINT "damage_profiles_streamer_id_streamers_id_fk" FOREIGN KEY ("streamer_id") REFERENCES "public"."streamers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hits" ADD CONSTRAINT "hits_battle_id_battles_id_fk" FOREIGN KEY ("battle_id") REFERENCES "public"."battles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hits" ADD CONSTRAINT "hits_inbound_event_id_inbound_events_id_fk" FOREIGN KEY ("inbound_event_id") REFERENCES "public"."inbound_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hits" ADD CONSTRAINT "hits_participant_id_battle_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "public"."battle_participants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbound_events" ADD CONSTRAINT "inbound_events_streamer_id_streamers_id_fk" FOREIGN KEY ("streamer_id") REFERENCES "public"."streamers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_damage_rules" ADD CONSTRAINT "subscription_damage_rules_damage_profile_id_damage_profiles_id_fk" FOREIGN KEY ("damage_profile_id") REFERENCES "public"."damage_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "battle_participants_battle_twitch_user_unique" ON "battle_participants" USING btree ("battle_id","twitch_user_id");--> statement-breakpoint
CREATE INDEX "battle_participants_ranking_idx" ON "battle_participants" USING btree ("battle_id","effective_damage");--> statement-breakpoint
CREATE UNIQUE INDEX "battles_one_active_per_streamer_unique" ON "battles" USING btree ("streamer_id") WHERE "battles"."status" = 'active';--> statement-breakpoint
CREATE INDEX "battles_streamer_created_idx" ON "battles" USING btree ("streamer_id","created_at");--> statement-breakpoint
CREATE INDEX "boss_templates_streamer_status_order_idx" ON "boss_templates" USING btree ("streamer_id","status","display_order","created_at");--> statement-breakpoint
CREATE INDEX "damage_profiles_streamer_status_name_idx" ON "damage_profiles" USING btree ("streamer_id","status","name");--> statement-breakpoint
CREATE UNIQUE INDEX "hits_battle_sequence_unique" ON "hits" USING btree ("battle_id","sequence");--> statement-breakpoint
CREATE UNIQUE INDEX "hits_inbound_event_unique" ON "hits" USING btree ("inbound_event_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inbound_events_provider_identity_unique" ON "inbound_events" USING btree ("provider","provider_event_id");--> statement-breakpoint
CREATE INDEX "inbound_events_status_received_idx" ON "inbound_events" USING btree ("processing_status","received_at");--> statement-breakpoint
CREATE UNIQUE INDEX "outbox_events_aggregate_event_unique" ON "outbox_events" USING btree ("aggregate_type","aggregate_id","aggregate_version","event_type");--> statement-breakpoint
CREATE INDEX "outbox_events_unpublished_idx" ON "outbox_events" USING btree ("created_at") WHERE "outbox_events"."published_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "streamers_twitch_broadcaster_id_unique" ON "streamers" USING btree ("twitch_broadcaster_id");--> statement-breakpoint
CREATE UNIQUE INDEX "streamers_public_slug_lower_unique" ON "streamers" USING btree (lower("public_slug"));