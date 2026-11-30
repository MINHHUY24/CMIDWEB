ALTER TYPE "WarehouseReservationStatus" ADD VALUE 'CONSUMED';
CREATE TYPE "WarehouseReservationSource" AS ENUM ('LEGACY', 'LOCAL', 'REMOTE');

ALTER TABLE "products" ALTER COLUMN "stock" TYPE DECIMAL(15,2);
ALTER TABLE "orders"
  ADD COLUMN "checkout_key" TEXT,
  ADD COLUMN "checkout_fingerprint" TEXT,
  ADD COLUMN "payment_expires_at" TIMESTAMP(3);
CREATE UNIQUE INDEX "orders_customer_id_checkout_key_key" ON "orders"("customer_id", "checkout_key");
CREATE INDEX "orders_status_payment_expires_at_idx" ON "orders"("status", "payment_expires_at");

ALTER TABLE "payment_transactions" ADD COLUMN "recipient_name" TEXT;
ALTER TABLE "casso_webhook_events"
  ADD COLUMN "reviewed_at" TIMESTAMP(3),
  ADD COLUMN "review_note" TEXT;

ALTER TABLE "warehouse_reservations"
  ADD COLUMN "source" "WarehouseReservationSource" NOT NULL DEFAULT 'LEGACY';
CREATE INDEX "warehouse_reservations_source_status_idx" ON "warehouse_reservations"("source", "status");

-- Previously fulfilled mock orders never reduced the local physical count.
-- Do not debit historic stock retroactively. Only carry still-open holds.
UPDATE "warehouse_reservations" r
SET "source" = 'LOCAL'
FROM "orders" o
WHERE o."id" = r."order_id"
  AND o."status" IN ('PENDING_PAYMENT', 'PAYMENT_FAILED', 'PENDING_CONFIRMATION', 'PROCESSING', 'AWAITING_PICKUP')
  AND (r."warehouse_reservation_id" LIKE 'mock-%' OR r."request_payload"->>'mode' = 'mock');

UPDATE "orders" o
SET "payment_expires_at" = p."deadline"
FROM (
  SELECT "orderId", MIN("expires_at") AS "deadline"
  FROM "payment_transactions"
  WHERE "expires_at" IS NOT NULL AND "provider" = 'CASSO'
  GROUP BY "orderId"
) p
WHERE o."id" = p."orderId" AND o."paymentMethod" = 'BANK_TRANSFER';

-- Manual transfers from the old UI had a countdown without a persisted date.
-- Recover a deadline only for outstanding local holds; leave other legacy orders for review.
UPDATE "orders" o
SET "payment_expires_at" = LEAST(r."expires_at", o."createdAt" + make_interval(secs =>
  COALESCE((SELECT "payment_qr_timeout_seconds" FROM "site_settings" WHERE "id" = 1), 300)))
FROM "warehouse_reservations" r
WHERE r."order_id" = o."id" AND r."source" = 'LOCAL'
  AND o."status" = 'PENDING_PAYMENT' AND o."paymentMethod" = 'BANK_TRANSFER'
  AND o."payment_expires_at" IS NULL;

UPDATE "warehouse_reservations" r
SET "expires_at" = o."payment_expires_at"
FROM "orders" o
WHERE o."id" = r."order_id" AND r."source" = 'LOCAL' AND o."status" = 'PENDING_PAYMENT';
