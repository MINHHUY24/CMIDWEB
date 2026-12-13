-- Additive only. Existing payment providers and orders remain unchanged.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
ALTER TYPE public."PaymentProvider" ADD VALUE IF NOT EXISTS 'SEPAY';
ALTER TABLE public."site_settings" ADD COLUMN IF NOT EXISTS "payment_config" JSONB;
COMMIT;
