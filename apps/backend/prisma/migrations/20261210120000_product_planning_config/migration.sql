ALTER TABLE "products"
  ADD COLUMN "isComparable" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "materialCalculatorEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "materialCalculatorConfig" JSONB;

ALTER TABLE "quotation_requests"
  ADD COLUMN "request_key" TEXT,
  ADD COLUMN "request_hash" TEXT;

CREATE UNIQUE INDEX "quotation_requests_customer_id_request_key_key"
  ON "quotation_requests"("customer_id", "request_key");
