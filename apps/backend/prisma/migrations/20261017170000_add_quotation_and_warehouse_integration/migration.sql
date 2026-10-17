-- Formal quotation workflow.  Contact inquiries remain unchanged so existing
-- public contact leads and their history are preserved.
CREATE TYPE "QuotationRequestStatus" AS ENUM ('NEW', 'PROCESSING', 'QUOTED', 'CLOSED', 'CANCELLED');
CREATE TYPE "QuotationStatus" AS ENUM ('DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CONVERTED');

CREATE TABLE "quotation_requests" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "customer_id" INTEGER NOT NULL,
  "customer_name" TEXT NOT NULL,
  "customer_email" TEXT NOT NULL,
  "customer_phone" TEXT NOT NULL,
  "site_address" TEXT NOT NULL,
  "note" TEXT,
  "attachment_urls" JSONB,
  "status" "QuotationRequestStatus" NOT NULL DEFAULT 'NEW',
  "assigned_to_id" INTEGER,
  "received_at" TIMESTAMP(3),
  "cancelled_at" TIMESTAMP(3),
  "cancellation_note" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "quotation_requests_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "quotation_requests_code_key" ON "quotation_requests"("code");
CREATE INDEX "quotation_requests_customer_id_created_at_idx" ON "quotation_requests"("customer_id", "created_at");
CREATE INDEX "quotation_requests_status_created_at_idx" ON "quotation_requests"("status", "created_at");
CREATE INDEX "quotation_requests_assigned_to_id_status_idx" ON "quotation_requests"("assigned_to_id", "status");
ALTER TABLE "quotation_requests" ADD CONSTRAINT "quotation_requests_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "quotation_requests" ADD CONSTRAINT "quotation_requests_assigned_to_id_fkey" FOREIGN KEY ("assigned_to_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "quotation_request_items" (
  "id" TEXT NOT NULL,
  "request_id" TEXT NOT NULL,
  "product_id" INTEGER NOT NULL,
  "product_name" TEXT NOT NULL,
  "sku" TEXT NOT NULL,
  "unit" TEXT,
  "quantity" DECIMAL(15,2) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "quotation_request_items_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "quotation_request_items_request_id_idx" ON "quotation_request_items"("request_id");
CREATE INDEX "quotation_request_items_product_id_idx" ON "quotation_request_items"("product_id");
ALTER TABLE "quotation_request_items" ADD CONSTRAINT "quotation_request_items_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "quotation_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "quotation_request_items" ADD CONSTRAINT "quotation_request_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "quotations" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "request_id" TEXT NOT NULL,
  "customer_id" INTEGER NOT NULL,
  "status" "QuotationStatus" NOT NULL DEFAULT 'DRAFT',
  "subtotal" DECIMAL(15,0) NOT NULL,
  "discount" DECIMAL(15,0) NOT NULL DEFAULT 0,
  "vat_percent" INTEGER NOT NULL DEFAULT 10,
  "vat" DECIMAL(15,0) NOT NULL DEFAULT 0,
  "shipping_fee" DECIMAL(15,0) NOT NULL DEFAULT 0,
  "total" DECIMAL(15,0) NOT NULL,
  "valid_until" TIMESTAMP(3) NOT NULL,
  "terms" TEXT,
  "note" TEXT,
  "sent_at" TIMESTAMP(3),
  "accepted_at" TIMESTAMP(3),
  "rejected_at" TIMESTAMP(3),
  "rejection_reason" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "quotations_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "quotations_code_key" ON "quotations"("code");
CREATE INDEX "quotations_customer_id_created_at_idx" ON "quotations"("customer_id", "created_at");
CREATE INDEX "quotations_request_id_created_at_idx" ON "quotations"("request_id", "created_at");
CREATE INDEX "quotations_status_valid_until_idx" ON "quotations"("status", "valid_until");
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "quotation_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "quotation_items" (
  "id" TEXT NOT NULL,
  "quotation_id" TEXT NOT NULL,
  "product_id" INTEGER NOT NULL,
  "product_name" TEXT NOT NULL,
  "sku" TEXT NOT NULL,
  "unit" TEXT,
  "quantity" DECIMAL(15,2) NOT NULL,
  "unit_price" DECIMAL(15,0) NOT NULL,
  "discount" DECIMAL(15,0) NOT NULL DEFAULT 0,
  "line_total" DECIMAL(15,0) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "quotation_items_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "quotation_items_quotation_id_idx" ON "quotation_items"("quotation_id");
CREATE INDEX "quotation_items_product_id_idx" ON "quotation_items"("product_id");
ALTER TABLE "quotation_items" ADD CONSTRAINT "quotation_items_quotation_id_fkey" FOREIGN KEY ("quotation_id") REFERENCES "quotations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "quotation_items" ADD CONSTRAINT "quotation_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "quotation_status_history" (
  "id" TEXT NOT NULL,
  "quotation_id" TEXT NOT NULL,
  "from_status" "QuotationStatus",
  "to_status" "QuotationStatus" NOT NULL,
  "actor" TEXT NOT NULL,
  "note" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "quotation_status_history_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "quotation_status_history_quotation_id_created_at_idx" ON "quotation_status_history"("quotation_id", "created_at");
ALTER TABLE "quotation_status_history" ADD CONSTRAINT "quotation_status_history_quotation_id_fkey" FOREIGN KEY ("quotation_id") REFERENCES "quotations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "orders" ADD COLUMN "quotation_id" TEXT;
CREATE UNIQUE INDEX "orders_quotation_id_key" ON "orders"("quotation_id");
ALTER TABLE "orders" ADD CONSTRAINT "orders_quotation_id_fkey" FOREIGN KEY ("quotation_id") REFERENCES "quotations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Preserve the original integer order quantities while allowing quotation
-- conversions to retain area-based units such as m2 exactly.
ALTER TABLE "order_items" ADD COLUMN "unit" TEXT;
ALTER TABLE "order_items"
  ALTER COLUMN "quantity" TYPE DECIMAL(15,2)
  USING "quantity"::DECIMAL(15,2);

-- Warehouse integration state belongs to CMID. It stores requests and last
-- known snapshots only; the warehouse database is never referenced directly.
CREATE TYPE "WarehouseSyncStatus" AS ENUM ('SUCCESS', 'FAILED', 'STALE');
CREATE TYPE "WarehouseReservationStatus" AS ENUM ('PENDING', 'RESERVED', 'RELEASED', 'FAILED', 'UNKNOWN');
CREATE TYPE "WarehouseOutboundStatus" AS ENUM ('PENDING', 'REQUESTED', 'ACCEPTED', 'PICKING', 'READY', 'DISPATCHED', 'FAILED', 'UNKNOWN');

CREATE TABLE "inventory_snapshots" (
  "sku" TEXT NOT NULL,
  "on_hand" INTEGER NOT NULL,
  "available" INTEGER NOT NULL,
  "warehouse_updated_at" TIMESTAMP(3),
  "last_synced_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "sync_status" "WarehouseSyncStatus" NOT NULL DEFAULT 'SUCCESS',
  "last_error" TEXT,
  CONSTRAINT "inventory_snapshots_pkey" PRIMARY KEY ("sku")
);
CREATE INDEX "inventory_snapshots_sync_status_last_synced_at_idx" ON "inventory_snapshots"("sync_status", "last_synced_at");

CREATE TABLE "warehouse_reservations" (
  "id" TEXT NOT NULL,
  "order_id" TEXT NOT NULL,
  "request_id" TEXT NOT NULL,
  "warehouse_reservation_id" TEXT,
  "status" "WarehouseReservationStatus" NOT NULL DEFAULT 'PENDING',
  "request_payload" JSONB NOT NULL,
  "response_payload" JSONB,
  "error_message" TEXT,
  "expires_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "warehouse_reservations_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "warehouse_reservations_order_id_key" ON "warehouse_reservations"("order_id");
CREATE UNIQUE INDEX "warehouse_reservations_request_id_key" ON "warehouse_reservations"("request_id");
CREATE INDEX "warehouse_reservations_status_updated_at_idx" ON "warehouse_reservations"("status", "updated_at");
ALTER TABLE "warehouse_reservations" ADD CONSTRAINT "warehouse_reservations_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "warehouse_outbound_requests" (
  "id" TEXT NOT NULL,
  "order_id" TEXT NOT NULL,
  "request_id" TEXT NOT NULL,
  "warehouse_request_id" TEXT,
  "status" "WarehouseOutboundStatus" NOT NULL DEFAULT 'PENDING',
  "request_payload" JSONB NOT NULL,
  "response_payload" JSONB,
  "error_message" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "warehouse_outbound_requests_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "warehouse_outbound_requests_order_id_key" ON "warehouse_outbound_requests"("order_id");
CREATE UNIQUE INDEX "warehouse_outbound_requests_request_id_key" ON "warehouse_outbound_requests"("request_id");
CREATE INDEX "warehouse_outbound_requests_status_updated_at_idx" ON "warehouse_outbound_requests"("status", "updated_at");
ALTER TABLE "warehouse_outbound_requests" ADD CONSTRAINT "warehouse_outbound_requests_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "warehouse_integration_logs" (
  "id" TEXT NOT NULL,
  "operation" TEXT NOT NULL,
  "entity_type" TEXT,
  "entity_id" TEXT,
  "request_id" TEXT,
  "success" BOOLEAN NOT NULL,
  "message" TEXT,
  "payload" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "warehouse_integration_logs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "warehouse_integration_logs_operation_created_at_idx" ON "warehouse_integration_logs"("operation", "created_at");
CREATE INDEX "warehouse_integration_logs_entity_type_entity_id_idx" ON "warehouse_integration_logs"("entity_type", "entity_id");
