CREATE TABLE "twitch_eventsub_subscriptions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"streamer_id" uuid NOT NULL,
	"subscription_type" text NOT NULL,
	"subscription_version" text NOT NULL,
	"condition" jsonb NOT NULL,
	"condition_key" char(64) NOT NULL,
	"desired" boolean DEFAULT true NOT NULL,
	"twitch_subscription_id" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"remote_status" text,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_at" timestamp with time zone,
	"locked_by" text,
	"last_error" text,
	"last_reconciled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "twitch_eventsub_status_check" CHECK ("twitch_eventsub_subscriptions"."status" in ('pending', 'verification_pending', 'enabled', 'revoked', 'authorization_required', 'retry')),
	CONSTRAINT "twitch_eventsub_lock_pair_check" CHECK (("twitch_eventsub_subscriptions"."locked_at" is null) = ("twitch_eventsub_subscriptions"."locked_by" is null))
);
--> statement-breakpoint
ALTER TABLE "twitch_eventsub_subscriptions" ADD CONSTRAINT "twitch_eventsub_subscriptions_streamer_id_streamers_id_fk" FOREIGN KEY ("streamer_id") REFERENCES "public"."streamers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "twitch_eventsub_desired_identity_unique" ON "twitch_eventsub_subscriptions" USING btree ("streamer_id","subscription_type","subscription_version","condition_key");--> statement-breakpoint
CREATE UNIQUE INDEX "twitch_eventsub_remote_id_unique" ON "twitch_eventsub_subscriptions" USING btree ("twitch_subscription_id") WHERE "twitch_eventsub_subscriptions"."twitch_subscription_id" is not null;--> statement-breakpoint
CREATE INDEX "twitch_eventsub_reconciliation_idx" ON "twitch_eventsub_subscriptions" USING btree ("available_at","updated_at");--> statement-breakpoint
CREATE INDEX "twitch_eventsub_streamer_idx" ON "twitch_eventsub_subscriptions" USING btree ("streamer_id","desired");