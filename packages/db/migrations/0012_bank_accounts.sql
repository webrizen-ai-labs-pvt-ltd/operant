ALTER TABLE "finance_settings" ADD COLUMN "bank_accounts" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "bank_account_id" text;--> statement-breakpoint
UPDATE "finance_settings" SET "bank_accounts" = jsonb_build_array(jsonb_strip_nulls("bank") || jsonb_build_object('id', gen_random_uuid()::text)) WHERE jsonb_strip_nulls("bank") <> '{}'::jsonb;
