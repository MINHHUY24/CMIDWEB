-- CMID: chỉ chạy sau khi 01 trả OK, đối chiếu project và có backup mới đã kiểm tra.
-- SQL nghiệp vụ bên dưới khớp migration 20261210120000_product_planning_config.
-- Không ghi vào _prisma_migrations. Nếu lỗi, ROLLBACK trong cùng phiên và kiểm tra lại 01.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $cmid_preflight$
DECLARE baseline_fingerprint text; baseline_count bigint; history_fingerprint text; history_count bigint;
BEGIN
  IF to_regclass('public.products') IS NULL OR to_regclass('public.quotation_requests') IS NULL
     OR to_regclass('public.orders') IS NULL OR to_regclass('public._prisma_migrations') IS NULL THEN
    RAISE EXCEPTION 'Thiếu bảng bắt buộc; dừng cập nhật.';
  END IF;
  IF to_regclass('public.inventory_balances') IS NULL OR to_regclass('public.inventory_movements') IS NULL
     OR to_regclass('public.inventory_reservations') IS NULL OR to_regclass('public.inventory_reservation_items') IS NULL
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='orders' AND column_name='idempotency_key') THEN
    RAISE EXCEPTION 'Thiếu cấu trúc tồn kho lịch sử; dừng cập nhật.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261018100000_add_manual_inventory_ledger'
      AND checksum='55f6833341a4e6136b8c0af048b6cf4d993b1b3c1e9f9a5de0b0675693df5dd2' AND finished_at IS NOT NULL AND rolled_back_at IS NULL) THEN
    RAISE EXCEPTION 'Không xác nhận được migration tồn kho lịch sử; dừng cập nhật.';
  END IF;
  SELECT count(*), md5(coalesce(string_agg(migration_name||'|'||checksum, E'\n' ORDER BY migration_name,checksum),''))
    INTO history_count, history_fingerprint FROM public._prisma_migrations
    WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL AND migration_name <> '20261210120000_product_planning_config';
  IF history_count <> 37 OR history_fingerprint <> 'fe3825ab844b38220f76e21c832ced17' THEN
    RAISE EXCEPTION 'Lịch sử migration đã khác bản backup đã kiểm tra; dừng cập nhật.';
  END IF;
  IF EXISTS (SELECT 1 FROM public._prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL)
     OR EXISTS (SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261210120000_product_planning_config' AND rolled_back_at IS NULL) THEN
    RAISE EXCEPTION 'Lịch sử migration không ở trạng thái chờ an toàn; dừng cập nhật.';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND
       ((table_name='products' AND column_name IN ('isComparable','materialCalculatorEnabled','materialCalculatorConfig'))
        OR (table_name='quotation_requests' AND column_name IN ('request_key','request_hash'))))
     OR to_regclass('public.quotation_requests_customer_id_request_key_key') IS NOT NULL THEN
    RAISE EXCEPTION 'Một cột hoặc index đã tồn tại; không tiếp tục trên cấu trúc chưa rõ.';
  END IF;
  SELECT md5(coalesce(string_agg(format('%s|%s|%s|%s|%s|%s|%s|%s|%s',n.nspname,c.relname,a.attname,tn.nspname,t.typname,a.atttypmod,a.attnotnull,a.attidentity,a.attgenerated), E'\n' ORDER BY n.nspname,c.relname,a.attname),'')) AS fingerprint, count(*) AS columns INTO baseline_fingerprint, baseline_count
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
  JOIN pg_type t ON t.oid=a.atttypid JOIN pg_namespace tn ON tn.oid=t.typnamespace
  WHERE c.relkind IN ('r','p') AND n.nspname IN ('public','auth','storage','realtime','vault')
  AND NOT (n.nspname='public' AND ((c.relname='products' AND a.attname IN ('isComparable','materialCalculatorEnabled','materialCalculatorConfig')) OR (c.relname='quotation_requests' AND a.attname IN ('request_key','request_hash'))));
  IF baseline_fingerprint <> '8c139c67651516d10fc7793c7184c293' OR baseline_count <> 885 THEN
    RAISE EXCEPTION 'Cấu trúc các cột cũ đã khác bản backup đã kiểm tra; dừng cập nhật.';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema='public'
      AND table_name IN ('order_items','quotation_items','quotation_request_items') AND column_name='quantity'
      AND numeric_precision=18 AND numeric_scale=3) <> 3 THEN
    RAISE EXCEPTION 'Kiểu số lượng lịch sử không khớp; dừng cập nhật.';
  END IF;
END
$cmid_preflight$;

-- Giữ nguyên từng câu lệnh của migration; schema public được chỉ rõ để tránh nhầm đích.
ALTER TABLE public."products"
  ADD COLUMN "isComparable" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "materialCalculatorEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "materialCalculatorConfig" JSONB;

ALTER TABLE public."quotation_requests"
  ADD COLUMN "request_key" TEXT,
  ADD COLUMN "request_hash" TEXT;

CREATE UNIQUE INDEX "quotation_requests_customer_id_request_key_key"
  ON public."quotation_requests"("customer_id", "request_key");
COMMIT;
