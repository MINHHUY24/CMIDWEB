-- Shared website configuration used to live in each browser's localStorage.
-- Keep defaults at the database layer so a newly provisioned Supabase project
-- renders a complete public site before the first administrator update.
ALTER TABLE "site_settings"
  ADD COLUMN IF NOT EXISTS "business_name" TEXT NOT NULL DEFAULT 'CMID Stone & Interior',
  ADD COLUMN IF NOT EXISTS "email" TEXT NOT NULL DEFAULT 'info@cmid.vn',
  ADD COLUMN IF NOT EXISTS "phone" TEXT NOT NULL DEFAULT '1800 6868',
  ADD COLUMN IF NOT EXISTS "address" TEXT NOT NULL DEFAULT '123 Lê Duẩn, Quận 1, TP. Hồ Chí Minh',
  ADD COLUMN IF NOT EXISTS "weekday_hours" TEXT NOT NULL DEFAULT '08:00 - 17:30',
  ADD COLUMN IF NOT EXISTS "weekend_hours" TEXT NOT NULL DEFAULT '08:00 - 17:00',
  ADD COLUMN IF NOT EXISTS "free_shipping_threshold" INTEGER NOT NULL DEFAULT 5000000,
  ADD COLUMN IF NOT EXISTS "default_vat_percent" INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS "payment_qr_timeout_seconds" INTEGER NOT NULL DEFAULT 300,
  ADD COLUMN IF NOT EXISTS "order_notification_email" TEXT NOT NULL DEFAULT 'sales@cmid.vn';

CREATE TABLE IF NOT EXISTS "showrooms" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "address" TEXT NOT NULL,
  "phone" TEXT,
  "email" TEXT,
  "hours" TEXT,
  "map_url" TEXT,
  "image" TEXT,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "showrooms_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "showrooms_status_sort_order_idx"
  ON "showrooms"("status", "sort_order");

-- Seed only when the table is empty; never overwrite a live Supabase setup.
INSERT INTO "showrooms" (
  "id", "name", "address", "phone", "email", "hours", "map_url", "image", "status", "sort_order", "created_at", "updated_at"
)
SELECT
  'showroom-hcm',
  'CMID Showroom TP. Hồ Chí Minh',
  '123 Lê Duẩn, Quận 1, TP. Hồ Chí Minh',
  '1800 6868',
  'info@cmid.vn',
  '08:00 đến 17:30, Thứ 2 đến Thứ 7',
  'https://maps.google.com',
  '',
  'ACTIVE',
  0,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "showrooms");

INSERT INTO "showrooms" (
  "id", "name", "address", "phone", "email", "hours", "map_url", "image", "status", "sort_order", "created_at", "updated_at"
)
SELECT
  'showroom-danang',
  'CMID Showroom Đà Nẵng',
  '456 Nguyễn Văn Linh, Hải Châu, Đà Nẵng',
  '0236 388 6868',
  'danang@cmid.vn',
  '08:00 đến 17:30, Thứ 2 đến Thứ 7',
  'https://maps.google.com',
  '',
  'ACTIVE',
  1,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM "showrooms" WHERE "id" = 'showroom-hcm')
  AND NOT EXISTS (SELECT 1 FROM "showrooms" WHERE "id" = 'showroom-danang');
