ALTER TABLE "twitch_connections" ADD COLUMN "refresh_locked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "twitch_connections" ADD COLUMN "refresh_locked_by" text;--> statement-breakpoint
ALTER TABLE "twitch_connections" ADD COLUMN "last_token_error" text;--> statement-breakpoint
ALTER TABLE "twitch_connections" ADD CONSTRAINT "twitch_connections_refresh_lock_pair_check" CHECK (("twitch_connections"."refresh_locked_at" is null) = ("twitch_connections"."refresh_locked_by" is null));