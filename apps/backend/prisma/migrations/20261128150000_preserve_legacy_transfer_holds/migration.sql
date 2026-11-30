ALTER TABLE "orders"
  ADD COLUMN "legacy_payment_review_required" BOOLEAN NOT NULL DEFAULT false;

-- These transfers predate the current checkout and have no payment intent.
-- Keep their existing stock commitments until an operator checks bank receipts.
UPDATE "orders" o
SET "legacy_payment_review_required" = true
WHERE o."paymentMethod" = 'BANK_TRANSFER'
  AND o."status" = 'PENDING_PAYMENT'
  AND o."paymentStatus" = 'PENDING'
  AND o."checkout_key" IS NULL
  AND o."payment_expires_at" <= timezone('UTC', CURRENT_TIMESTAMP)
  AND EXISTS (
    SELECT 1 FROM "warehouse_reservations" r
    WHERE r."order_id" = o."id" AND r."source" = 'LOCAL' AND r."status" = 'RESERVED'
  )
  AND NOT EXISTS (SELECT 1 FROM "payment_transactions" p WHERE p."orderId" = o."id");
