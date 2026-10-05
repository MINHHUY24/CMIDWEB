-- Persist the customer profile shown at checkout instead of keeping it only in
-- the browser.  The delivery address on an order remains a historical snapshot.
ALTER TABLE "users"
  ADD COLUMN "birth_date" DATE,
  ADD COLUMN "gender" TEXT,
  ADD COLUMN "city" TEXT,
  ADD COLUMN "district" TEXT,
  ADD COLUMN "ward" TEXT,
  ADD COLUMN "address" TEXT;

-- New orders are owned by the authenticated customer.  Keep this nullable so
-- historical guest orders and data imported from earlier versions remain valid.
ALTER TABLE "orders"
  ADD COLUMN "customer_id" INTEGER;

-- Match existing orders to customer accounts by normalized email.  This is a
-- one-time compatibility backfill; requests still use the authenticated user
-- and never expose orders that do not match that account.
UPDATE "orders" AS "order"
SET "customer_id" = "user"."id"
FROM "users" AS "user"
WHERE "order"."customer_id" IS NULL
  AND "user"."role" = 'CUSTOMER'
  AND LOWER(BTRIM("order"."customerEmail")) = LOWER(BTRIM("user"."email"));

CREATE INDEX "orders_customer_id_createdAt_idx"
  ON "orders"("customer_id", "createdAt");

ALTER TABLE "orders"
  ADD CONSTRAINT "orders_customer_id_fkey"
  FOREIGN KEY ("customer_id") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
