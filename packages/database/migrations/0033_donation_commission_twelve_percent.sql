ALTER TABLE "streamers" ALTER COLUMN "platform_commission_basis_points" SET DEFAULT 1200;
--> statement-breakpoint
-- Upgrade only untouched legacy-default policies. Custom rates and revised
-- policies remain intact; frozen quotes/transactions are deliberately unchanged.
UPDATE "streamers"
SET "platform_commission_basis_points" = 1200,
    "commission_revision" = "commission_revision" + 1
WHERE "platform_commission_basis_points" = 1000
  AND "commission_revision" = 1;
