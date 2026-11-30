-- Outstanding COD orders created before warehouse reservations still commit stock.
-- Carry those existing commitments forward without adjusting on-hand stock or old orders.
INSERT INTO "warehouse_reservations" (
  "id", "order_id", "request_id", "source", "status", "request_payload", "updated_at"
)
SELECT
  'cod-backfill-' || o."id",
  o."id",
  'LOCAL-COD-BACKFILL-' || o."id",
  'LOCAL',
  'RESERVED',
  jsonb_build_object('mode', 'local', 'reason', 'existing-open-cod-order'),
  CURRENT_TIMESTAMP
FROM "orders" o
WHERE o."paymentMethod" = 'COD'
  AND o."status" IN ('PENDING_CONFIRMATION', 'PROCESSING', 'AWAITING_PICKUP')
  AND o."paymentStatus" NOT IN ('FAILED', 'REFUNDED')
  AND EXISTS (SELECT 1 FROM "order_items" i WHERE i."orderId" = o."id" AND i."quantity" > 0)
  AND NOT EXISTS (SELECT 1 FROM "order_items" i WHERE i."orderId" = o."id" AND i."quantity" <= 0)
  AND NOT EXISTS (SELECT 1 FROM "warehouse_reservations" r WHERE r."order_id" = o."id")
ON CONFLICT ("order_id") DO NOTHING;
