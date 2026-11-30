ALTER TYPE "PaymentProvider" ADD VALUE 'CASSO';

ALTER TABLE "payment_transactions"
  ADD COLUMN "expires_at" TIMESTAMP(3),
  ADD COLUMN "recipient_account" TEXT;

CREATE TABLE "casso_webhook_events" (
  "transaction_id" TEXT NOT NULL,
  "reference" TEXT,
  "amount" DECIMAL(16,0) NOT NULL,
  "payment_code" TEXT,
  "order_id" TEXT,
  "outcome" TEXT NOT NULL,
  "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "casso_webhook_events_pkey" PRIMARY KEY ("transaction_id")
);

CREATE INDEX "casso_webhook_events_outcome_received_at_idx"
  ON "casso_webhook_events"("outcome", "received_at");
