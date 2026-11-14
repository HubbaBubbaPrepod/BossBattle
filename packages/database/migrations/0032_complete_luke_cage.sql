CREATE TABLE "donation_alerts_connections" (
	"streamer_id" uuid PRIMARY KEY NOT NULL,
	"account_id" text,
	"display_name" text,
	"access_token_encrypted" text,
	"refresh_token_encrypted" text,
	"access_token_expires_at" timestamp with time zone,
	"version" bigint DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "donation_alerts_connections_account_id_unique" UNIQUE("account_id")
);
--> statement-breakpoint
CREATE TABLE "donation_alerts_oauth_requests" (
	"state_hash" char(64) PRIMARY KEY NOT NULL,
	"browser_nonce_hash" char(64) NOT NULL,
	"streamer_id" uuid NOT NULL,
	"connection_version" bigint NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "donation_alerts_connections" ADD CONSTRAINT "donation_alerts_connections_streamer_id_streamers_id_fk" FOREIGN KEY ("streamer_id") REFERENCES "public"."streamers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_alerts_oauth_requests" ADD CONSTRAINT "donation_alerts_oauth_requests_streamer_id_streamers_id_fk" FOREIGN KEY ("streamer_id") REFERENCES "public"."streamers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "donation_alerts_oauth_expires_idx" ON "donation_alerts_oauth_requests" USING btree ("expires_at");