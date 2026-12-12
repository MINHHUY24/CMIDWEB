-- Manual inventory is a transactional ledger.  `products.stock` and
-- `products.stockByStore` remain compatibility projections only; every new
-- manual adjustment and reservation uses inventory_balances as its source.
CREATE TYPE "InventoryReservationStatus" AS ENUM ('RESERVED', 'RELEASED', 'COMMITTED', 'EXPIRED');
CREATE TYPE "InventoryMovementType" AS ENUM ('ADJUSTMENT', 'RESERVATION', 'RELEASE', 'COMMIT', 'RETURN');

-- Preserve existing values while allowing area-based quantities to retain up
-- to three decimal places end-to-end (quotation, order and inventory ledger).
ALTER TABLE "quotation_request_items"
  ALTER COLUMN "quantity" TYPE DECIMAL(18,3)
  USING "quantity"::DECIMAL(18,3);
ALTER TABLE "quotation_items"
  ALTER COLUMN "quantity" TYPE DECIMAL(18,3)
  USING "quantity"::DECIMAL(18,3);
ALTER TABLE "order_items"
  ALTER COLUMN "quantity" TYPE DECIMAL(18,3)
  USING "quantity"::DECIMAL(18,3);

CREATE TABLE "inventory_balances" (
  "id" TEXT NOT NULL,
  "product_id" INTEGER NOT NULL,
  "showroom_id" TEXT NOT NULL,
  "on_hand" DECIMAL(18,3) NOT NULL DEFAULT 0,
  "reserved" DECIMAL(18,3) NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "inventory_balances_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inventory_balances_on_hand_nonnegative" CHECK ("on_hand" >= 0),
  CONSTRAINT "inventory_balances_reserved_nonnegative" CHECK ("reserved" >= 0),
  CONSTRAINT "inventory_balances_available_nonnegative" CHECK ("on_hand" >= "reserved")
);
CREATE UNIQUE INDEX "inventory_balances_product_id_showroom_id_key" ON "inventory_balances"("product_id", "showroom_id");
CREATE INDEX "inventory_balances_showroom_id_idx" ON "inventory_balances"("showroom_id");
CREATE INDEX "inventory_balances_product_id_updated_at_idx" ON "inventory_balances"("product_id", "updated_at");
ALTER TABLE "inventory_balances" ADD CONSTRAINT "inventory_balances_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Move every valid old per-store value without assuming that historic store
-- identifiers already exist as rows in showrooms. This prevents a failed FK
-- cleanup from dropping stock during deployment.
INSERT INTO "inventory_balances" ("id", "product_id", "showroom_id", "on_hand", "reserved", "updated_at")
SELECT
  'legacy-balance-' || legacy."product_id"::TEXT || '-' || md5(legacy."showroom_id"),
  legacy."product_id",
  legacy."showroom_id",
  legacy."on_hand",
  0,
  CURRENT_TIMESTAMP
FROM (
  SELECT
    p."id" AS "product_id",
    btrim(item->>'storeId') AS "showroom_id",
    SUM(
      CASE
        WHEN COALESCE(item->>'quantity', '') ~ '^[0-9]{1,15}(\.[0-9]{1,3})?$'
          THEN (item->>'quantity')::DECIMAL(18,3)
        ELSE 0
      END
    ) AS "on_hand"
  FROM "products" p
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE
      WHEN jsonb_typeof(p."stockByStore") = 'array' THEN p."stockByStore"
      ELSE '[]'::jsonb
    END
  ) AS item
  WHERE jsonb_typeof(item) = 'object'
    AND btrim(COALESCE(item->>'storeId', '')) <> ''
  GROUP BY p."id", btrim(item->>'storeId')
) legacy
ON CONFLICT ("product_id", "showroom_id")
DO UPDATE SET "on_hand" = EXCLUDED."on_hand", "updated_at" = CURRENT_TIMESTAMP;

-- A legacy total that has no per-store allocation, or exceeds the valid
-- per-store sum, retains its unmatched remainder under a deterministic legacy
-- store key. Admin can later allocate this remainder to a real showroom; no
-- positive quantity is silently discarded merely because old fields disagreed.
INSERT INTO "inventory_balances" ("id", "product_id", "showroom_id", "on_hand", "reserved", "updated_at")
SELECT
  'legacy-balance-' || p."id"::TEXT || '-unassigned',
  p."id",
  '__legacy_unassigned__',
  (p."stock"::DECIMAL(18,3) - COALESCE(existing."allocated_on_hand", 0)),
  0,
  CURRENT_TIMESTAMP
FROM "products" p
LEFT JOIN LATERAL (
  SELECT SUM(b."on_hand") AS "allocated_on_hand"
  FROM "inventory_balances" b
  WHERE b."product_id" = p."id"
) existing ON TRUE
WHERE p."stock" IS NOT NULL
  AND p."stock" >= 0
  AND p."stock"::DECIMAL(18,3) > COALESCE(existing."allocated_on_hand", 0)
ON CONFLICT ("product_id", "showroom_id")
DO UPDATE SET "on_hand" = EXCLUDED."on_hand", "updated_at" = CURRENT_TIMESTAMP;

CREATE TABLE "inventory_reservations" (
  "id" TEXT NOT NULL,
  "order_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "status" "InventoryReservationStatus" NOT NULL DEFAULT 'RESERVED',
  "expires_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "inventory_reservations_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "inventory_reservations_order_id_key" ON "inventory_reservations"("order_id");
CREATE UNIQUE INDEX "inventory_reservations_idempotency_key_key" ON "inventory_reservations"("idempotency_key");
CREATE INDEX "inventory_reservations_status_expires_at_idx" ON "inventory_reservations"("status", "expires_at");
ALTER TABLE "inventory_reservations" ADD CONSTRAINT "inventory_reservations_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "inventory_reservation_items" (
  "id" TEXT NOT NULL,
  "reservation_id" TEXT NOT NULL,
  "product_id" INTEGER NOT NULL,
  "showroom_id" TEXT NOT NULL,
  "quantity" DECIMAL(18,3) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventory_reservation_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inventory_reservation_items_quantity_positive" CHECK ("quantity" > 0)
);
CREATE UNIQUE INDEX "inventory_reservation_items_reservation_id_product_id_showroom_id_key" ON "inventory_reservation_items"("reservation_id", "product_id", "showroom_id");
CREATE INDEX "inventory_reservation_items_product_id_showroom_id_idx" ON "inventory_reservation_items"("product_id", "showroom_id");
ALTER TABLE "inventory_reservation_items" ADD CONSTRAINT "inventory_reservation_items_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "inventory_reservations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inventory_reservation_items" ADD CONSTRAINT "inventory_reservation_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "inventory_movements" (
  "id" TEXT NOT NULL,
  "balance_id" TEXT NOT NULL,
  "product_id" INTEGER NOT NULL,
  "showroom_id" TEXT NOT NULL,
  "reservation_id" TEXT,
  "order_id" TEXT,
  "type" "InventoryMovementType" NOT NULL,
  "quantity" DECIMAL(18,3) NOT NULL,
  "on_hand_before" DECIMAL(18,3) NOT NULL,
  "on_hand_after" DECIMAL(18,3) NOT NULL,
  "reserved_before" DECIMAL(18,3) NOT NULL,
  "reserved_after" DECIMAL(18,3) NOT NULL,
  "actor_id" INTEGER,
  "actor_email" TEXT,
  "reason" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventory_movements_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "inventory_movements_idempotency_key_key" ON "inventory_movements"("idempotency_key");
CREATE INDEX "inventory_movements_product_id_showroom_id_created_at_idx" ON "inventory_movements"("product_id", "showroom_id", "created_at");
CREATE INDEX "inventory_movements_order_id_created_at_idx" ON "inventory_movements"("order_id", "created_at");
CREATE INDEX "inventory_movements_reservation_id_created_at_idx" ON "inventory_movements"("reservation_id", "created_at");
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_balance_id_fkey" FOREIGN KEY ("balance_id") REFERENCES "inventory_balances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "inventory_reservations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "orders" ADD COLUMN "idempotency_key" TEXT;
CREATE UNIQUE INDEX "orders_idempotency_key_key" ON "orders"("idempotency_key");

-- Backfill Product's read-only compatibility projection from the new source.
-- It remains useful to an older admin UI during rollout but will be refreshed
-- by the manual inventory service after every legitimate mutation.
UPDATE "products" p
SET
  -- `products.stock` is a legacy integer projection.  Do not silently round
  -- a fractional manual balance into it; fractional quantities remain fully
  -- represented by inventory_balances / stockByStore.
  "stock" = CASE
    WHEN projection.total_on_hand = trunc(projection.total_on_hand)
      THEN projection.total_on_hand::INTEGER
    ELSE NULL
  END,
  "stockByStore" = projection.by_store
FROM (
  SELECT
    b."product_id",
    SUM(b."on_hand") AS total_on_hand,
    jsonb_agg(
      jsonb_build_object('storeId', b."showroom_id", 'quantity', b."on_hand")
      ORDER BY b."showroom_id"
    ) AS by_store
  FROM "inventory_balances" b
  GROUP BY b."product_id"
) projection
WHERE projection."product_id" = p."id";
