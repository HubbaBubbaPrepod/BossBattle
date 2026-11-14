CREATE TABLE "payment_accounts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"streamer_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"provider_account_id" text,
	"country" char(2) NOT NULL,
	"settlement_currency" char(3) NOT NULL,
	"supported_currencies" jsonb NOT NULL,
	"status" text DEFAULT 'not_started' NOT NULL,
	"charges_enabled" boolean DEFAULT false NOT NULL,
	"payouts_enabled" boolean DEFAULT false NOT NULL,
	"platform_fees_enabled" boolean DEFAULT false NOT NULL,
	"capability_snapshot" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"version" bigint DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_accounts_status_check" CHECK ("payment_accounts"."status" in ('not_started', 'information_required', 'provider_review', 'charges_enabled', 'payouts_enabled', 'restricted', 'disabled'))
);
--> statement-breakpoint
ALTER TABLE "donation_quotes" ADD COLUMN "payment_account_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "donation_quotes" ADD COLUMN "payment_provider" text NOT NULL;--> statement-breakpoint
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_streamer_id_streamers_id_fk" FOREIGN KEY ("streamer_id") REFERENCES "public"."streamers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payment_accounts_streamer_provider_unique" ON "payment_accounts" USING btree ("streamer_id","provider");--> statement-breakpoint
CREATE INDEX "payment_accounts_streamer_status_idx" ON "payment_accounts" USING btree ("streamer_id","status");--> statement-breakpoint
ALTER TABLE "donation_quotes" ADD CONSTRAINT "donation_quotes_payment_account_id_payment_accounts_id_fk" FOREIGN KEY ("payment_account_id") REFERENCES "public"."payment_accounts"("id") ON DELETE no action ON UPDATE no action;