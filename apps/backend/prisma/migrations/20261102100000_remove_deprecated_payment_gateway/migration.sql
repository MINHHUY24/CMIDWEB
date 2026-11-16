-- Retire the no-longer-supported payment gateway values while preserving
-- the generic order, transaction, and manual-refund tables.
CREATE TYPE "PaymentMethod_new" AS ENUM ('BANK_TRANSFER', 'COD');

ALTER TABLE "orders"
  ALTER COLUMN "paymentMethod" TYPE "PaymentMethod_new"
  USING ("paymentMethod"::text::"PaymentMethod_new");

ALTER TABLE "payment_transactions"
  ALTER COLUMN "method" TYPE "PaymentMethod_new"
  USING ("method"::text::"PaymentMethod_new");

DROP TYPE "PaymentMethod";
ALTER TYPE "PaymentMethod_new" RENAME TO "PaymentMethod";

CREATE TYPE "PaymentProvider_new" AS ENUM ('MANUAL');

ALTER TABLE "payment_transactions"
  ALTER COLUMN "provider" TYPE "PaymentProvider_new"
  USING ("provider"::text::"PaymentProvider_new");

ALTER TABLE "refunds"
  ALTER COLUMN "provider" TYPE "PaymentProvider_new"
  USING ("provider"::text::"PaymentProvider_new");

DROP TYPE "PaymentProvider";
ALTER TYPE "PaymentProvider_new" RENAME TO "PaymentProvider";
