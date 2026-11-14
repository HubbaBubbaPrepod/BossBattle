CREATE TABLE "managed_channel_point_rewards" (
	"id" uuid PRIMARY KEY NOT NULL,
	"streamer_id" uuid NOT NULL,
	"reward_slot" integer NOT NULL,
	"twitch_reward_id" text,
	"desired_battle_id" uuid,
	"desired_title" text,
	"desired_prompt" text,
	"desired_cost" bigint,
	"desired_enabled" boolean DEFAULT false NOT NULL,
	"observed_title" text,
	"observed_prompt" text,
	"observed_cost" bigint,
	"observed_enabled" boolean,
	"sync_status" text DEFAULT 'pending_create' NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_at" timestamp with time zone,
	"locked_by" text,
	"last_error" text,
	"last_synchronized_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "managed_channel_point_rewards_slot_check" CHECK ("managed_channel_point_rewards"."reward_slot" >= 0 and "managed_channel_point_rewards"."reward_slot" < 10),
	CONSTRAINT "managed_channel_point_rewards_desired_cost_check" CHECK ("managed_channel_point_rewards"."desired_cost" is null or "managed_channel_point_rewards"."desired_cost" > 0),
	CONSTRAINT "managed_channel_point_rewards_observed_cost_check" CHECK ("managed_channel_point_rewards"."observed_cost" is null or "managed_channel_point_rewards"."observed_cost" > 0),
	CONSTRAINT "managed_channel_point_rewards_status_check" CHECK ("managed_channel_point_rewards"."sync_status" in ('pending_create', 'pending_update', 'synchronized', 'externally_modified', 'missing', 'authorization_required', 'unsupported_channel', 'failed_retryable')),
	CONSTRAINT "managed_channel_point_rewards_lock_pair_check" CHECK (("managed_channel_point_rewards"."locked_at" is null) = ("managed_channel_point_rewards"."locked_by" is null))
);
--> statement-breakpoint
ALTER TABLE "battles" DROP CONSTRAINT "battles_status_check";--> statement-breakpoint
DROP INDEX "battles_one_active_per_streamer_unique";--> statement-breakpoint
ALTER TABLE "battles" ADD COLUMN "activation_attempt_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "battles" ADD COLUMN "activation_available_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "battles" ADD COLUMN "activation_locked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "battles" ADD COLUMN "activation_locked_by" text;--> statement-breakpoint
ALTER TABLE "battles" ADD COLUMN "activation_error" text;--> statement-breakpoint
ALTER TABLE "channel_point_damage_rules" ADD COLUMN "reward_slot" integer;--> statement-breakpoint
UPDATE "channel_point_damage_rules" SET "reward_slot" = "display_order";--> statement-breakpoint
ALTER TABLE "channel_point_damage_rules" ALTER COLUMN "reward_slot" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "managed_channel_point_rewards" ADD CONSTRAINT "managed_channel_point_rewards_streamer_id_streamers_id_fk" FOREIGN KEY ("streamer_id") REFERENCES "public"."streamers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "managed_channel_point_rewards" ADD CONSTRAINT "managed_channel_point_rewards_desired_battle_id_battles_id_fk" FOREIGN KEY ("desired_battle_id") REFERENCES "public"."battles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "managed_channel_point_rewards_streamer_slot_unique" ON "managed_channel_point_rewards" USING btree ("streamer_id","reward_slot");--> statement-breakpoint
CREATE UNIQUE INDEX "managed_channel_point_rewards_remote_id_unique" ON "managed_channel_point_rewards" USING btree ("twitch_reward_id") WHERE "managed_channel_point_rewards"."twitch_reward_id" is not null;--> statement-breakpoint
CREATE INDEX "managed_channel_point_rewards_work_idx" ON "managed_channel_point_rewards" USING btree ("available_at","updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "battles_one_open_per_streamer_unique" ON "battles" USING btree ("streamer_id") WHERE "battles"."status" in ('preparing', 'active');--> statement-breakpoint
CREATE UNIQUE INDEX "channel_point_damage_rules_profile_slot_unique" ON "channel_point_damage_rules" USING btree ("damage_profile_id","reward_slot");--> statement-breakpoint
ALTER TABLE "battles" ADD CONSTRAINT "battles_activation_lock_pair_check" CHECK (("battles"."activation_locked_at" is null) = ("battles"."activation_locked_by" is null));--> statement-breakpoint
ALTER TABLE "battles" ADD CONSTRAINT "battles_status_check" CHECK ("battles"."status" in ('preparing', 'active', 'defeated', 'stopped'));--> statement-breakpoint
ALTER TABLE "channel_point_damage_rules" ADD CONSTRAINT "channel_point_damage_rules_slot_check" CHECK ("channel_point_damage_rules"."reward_slot" >= 0 and "channel_point_damage_rules"."reward_slot" < 10);
