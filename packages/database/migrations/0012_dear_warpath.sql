CREATE TABLE "payment_operations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"transaction_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"provider_operation_id" text,
	"operation_type" text NOT NULL,
	"status" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"currency" char(3) NOT NULL,
	"idempotency_key" text NOT NULL,
	"provider_payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_operations_type_check" CHECK ("payment_operations"."operation_type" in ('authorization', 'capture', 'cancellation', 'refund', 'dispute', 'fee_adjustment', 'payout', 'settlement')),
	CONSTRAINT "payment_operations_status_check" CHECK ("payment_operations"."status" in ('pending', 'succeeded', 'failed')),
	CONSTRAINT "payment_operations_amount_check" CHECK ("payment_operations"."amount_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "payment_transactions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"quote_id" uuid NOT NULL,
	"streamer_id" uuid NOT NULL,
	"battle_id" uuid NOT NULL,
	"payment_account_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"provider_payment_id" text,
	"checkout_idempotency_key" text NOT NULL,
	"status" text DEFAULT 'created' NOT NULL,
	"amount_minor" bigint NOT NULL,
	"currency" char(3) NOT NULL,
	"expected_damage" bigint NOT NULL,
	"final_damage" bigint,
	"provider_fee_minor" bigint,
	"platform_fee_minor" bigint NOT NULL,
	"streamer_gross_minor" bigint NOT NULL,
	"streamer_net_minor" bigint,
	"commission_basis_points" integer NOT NULL,
	"commission_revision" integer NOT NULL,
	"donor_twitch_user_id" text,
	"donor_display_name" text,
	"donor_message" text,
	"donor_is_anonymous" boolean DEFAULT true NOT NULL,
	"donor_show_publicly" boolean DEFAULT true NOT NULL,
	"checkout_url" text,
	"provider_state" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"succeeded_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"refunded_at" timestamp with time zone,
	"disputed_at" timestamp with time zone,
	"version" bigint DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_transactions_status_check" CHECK ("payment_transactions"."status" in ('created', 'pending_viewer_action', 'processing', 'succeeded', 'cancelled', 'failed', 'partially_refunded', 'refunded', 'disputed')),
	CONSTRAINT "payment_transactions_amount_check" CHECK ("payment_transactions"."amount_minor" > 0),
	CONSTRAINT "payment_transactions_damage_check" CHECK ("payment_transactions"."expected_damage" >= 0 and ("payment_transactions"."final_damage" is null or "payment_transactions"."final_damage" >= 0)),
	CONSTRAINT "payment_transactions_quote_split_check" CHECK ("payment_transactions"."platform_fee_minor" >= 0 and "payment_transactions"."streamer_gross_minor" >= 0 and "payment_transactions"."platform_fee_minor" + "payment_transactions"."streamer_gross_minor" = "payment_transactions"."amount_minor"),
	CONSTRAINT "payment_transactions_final_split_check" CHECK (("payment_transactions"."provider_fee_minor" is null and "payment_transactions"."streamer_net_minor" is null) or ("payment_transactions"."provider_fee_minor" >= 0 and "payment_transactions"."streamer_net_minor" >= 0 and "payment_transactions"."provider_fee_minor" + "payment_transactions"."platform_fee_minor" + "payment_transactions"."streamer_net_minor" = "payment_transactions"."amount_minor")),
	CONSTRAINT "payment_transactions_commission_check" CHECK ("payment_transactions"."commission_basis_points" >= 0 and "payment_transactions"."commission_basis_points" <= 10000 and "payment_transactions"."commission_revision" > 0)
);
--> statement-breakpoint
ALTER TABLE "payment_operations" ADD CONSTRAINT "payment_operations_transaction_id_payment_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."payment_transactions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_quote_id_donation_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."donation_quotes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_streamer_id_streamers_id_fk" FOREIGN KEY ("streamer_id") REFERENCES "public"."streamers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_battle_id_battles_id_fk" FOREIGN KEY ("battle_id") REFERENCES "public"."battles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_payment_account_id_payment_accounts_id_fk" FOREIGN KEY ("payment_account_id") REFERENCES "public"."payment_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payment_operations_transaction_key_unique" ON "payment_operations" USING btree ("transaction_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_operations_provider_operation_unique" ON "payment_operations" USING btree ("provider","provider_operation_id") WHERE "payment_operations"."provider_operation_id" is not null;--> statement-breakpoint
CREATE INDEX "payment_operations_transaction_created_idx" ON "payment_operations" USING btree ("transaction_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_transactions_quote_unique" ON "payment_transactions" USING btree ("quote_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_transactions_streamer_checkout_key_unique" ON "payment_transactions" USING btree ("streamer_id","checkout_idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_transactions_provider_payment_unique" ON "payment_transactions" USING btree ("provider","provider_payment_id") WHERE "payment_transactions"."provider_payment_id" is not null;--> statement-breakpoint
CREATE INDEX "payment_transactions_streamer_created_idx" ON "payment_transactions" USING btree ("streamer_id","created_at");--> statement-breakpoint
CREATE INDEX "payment_transactions_status_updated_idx" ON "payment_transactions" USING btree ("status","updated_at");