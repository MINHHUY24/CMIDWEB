-- CMID: kiểm tra chỉ đọc TRƯỚC khi chạy 02. Không thay đổi dữ liệu.
-- Chỉ tiếp tục nếu mọi dòng yêu cầu đều là OK; đối chiếu project trên Dashboard.
WITH baseline_schema AS (
SELECT md5(coalesce(string_agg(format('%s|%s|%s|%s|%s|%s|%s|%s|%s',n.nspname,c.relname,a.attname,tn.nspname,t.typname,a.atttypmod,a.attnotnull,a.attidentity,a.attgenerated), E'\n' ORDER BY n.nspname,c.relname,a.attname),'')) AS fingerprint, count(*) AS columns
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
JOIN pg_type t ON t.oid=a.atttypid JOIN pg_namespace tn ON tn.oid=t.typnamespace
WHERE c.relkind IN ('r','p') AND n.nspname IN ('public','auth','storage','realtime','vault')
AND NOT (n.nspname='public' AND ((c.relname='products' AND a.attname IN ('isComparable','materialCalculatorEnabled','materialCalculatorConfig')) OR (c.relname='quotation_requests' AND a.attname IN ('request_key','request_hash'))))
), migration_baseline AS (
SELECT count(*) AS n, md5(coalesce(string_agg(migration_name||'|'||checksum, E'\n' ORDER BY migration_name,checksum),'')) AS fingerprint
FROM public._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
  AND migration_name <> '20261210120000_product_planning_config'
), expected_columns(table_name, column_name) AS (
  VALUES ('products','isComparable'), ('products','materialCalculatorEnabled'),
         ('products','materialCalculatorConfig'), ('quotation_requests','request_key'),
         ('quotation_requests','request_hash')
), ledger(table_name) AS (
  VALUES ('inventory_balances'), ('inventory_movements'),
         ('inventory_reservations'), ('inventory_reservation_items')
), checks AS (
  SELECT '01_project_database' AS check_name, 'XAC_NHAN_THU_CONG' AS status,
         jsonb_build_object('database',current_database(),'server_version',current_setting('server_version'),
           'instruction','Kiểm tra đúng project Supabase trên Dashboard; tên database không đủ xác nhận project.') AS details
  UNION ALL
  SELECT '02_required_tables',
    CASE WHEN to_regclass('public.products') IS NOT NULL AND to_regclass('public.quotation_requests') IS NOT NULL
      AND to_regclass('public.orders') IS NOT NULL AND to_regclass('public._prisma_migrations') IS NOT NULL THEN 'OK' ELSE 'DUNG' END,
    jsonb_build_object('products',to_regclass('public.products') IS NOT NULL,'quotation_requests',to_regclass('public.quotation_requests') IS NOT NULL,
      'orders',to_regclass('public.orders') IS NOT NULL,'prisma_history',to_regclass('public._prisma_migrations') IS NOT NULL)
  UNION ALL
  SELECT '03_legacy_ledger', CASE WHEN bool_and(to_regclass('public.'||table_name) IS NOT NULL) THEN 'OK' ELSE 'DUNG' END,
    jsonb_object_agg(table_name,to_regclass('public.'||table_name) IS NOT NULL) FROM ledger
  UNION ALL
  SELECT '04_legacy_order_key', CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='orders' AND column_name='idempotency_key') THEN 'OK' ELSE 'DUNG' END,
    jsonb_build_object('column','orders.idempotency_key')
  UNION ALL
  SELECT '05_new_columns_absent', CASE WHEN count(c.column_name)=0 THEN 'OK' ELSE 'DUNG' END,
    jsonb_agg(jsonb_build_object('table',e.table_name,'column',e.column_name,'exists',c.column_name IS NOT NULL) ORDER BY e.table_name,e.column_name)
  FROM expected_columns e LEFT JOIN information_schema.columns c ON c.table_schema='public' AND c.table_name=e.table_name AND c.column_name=e.column_name
  UNION ALL
  SELECT '06_new_index_absent', CASE WHEN to_regclass('public.quotation_requests_customer_id_request_key_key') IS NULL THEN 'OK' ELSE 'DUNG' END,
    jsonb_build_object('index','quotation_requests_customer_id_request_key_key','exists',to_regclass('public.quotation_requests_customer_id_request_key_key') IS NOT NULL)
  UNION ALL
  SELECT '07_legacy_migration', CASE WHEN EXISTS (SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261018100000_add_manual_inventory_ledger' AND checksum='55f6833341a4e6136b8c0af048b6cf4d993b1b3c1e9f9a5de0b0675693df5dd2' AND finished_at IS NOT NULL AND rolled_back_at IS NULL) THEN 'OK' ELSE 'DUNG' END,
    jsonb_build_object('migration','20261018100000_add_manual_inventory_ledger','checksum_expected','55f6833341a4e6136b8c0af048b6cf4d993b1b3c1e9f9a5de0b0675693df5dd2')
  UNION ALL
  SELECT '08_target_not_recorded', CASE WHEN NOT EXISTS (SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261210120000_product_planning_config' AND rolled_back_at IS NULL) THEN 'OK' ELSE 'DUNG' END,
    jsonb_build_object('migration','20261210120000_product_planning_config','file_sha256','001bb99b110117fe9a6d7c2e3bfb39ab870e21307fbcd01dec2b633ab72cb016')
  UNION ALL
  SELECT '09_no_failed_migrations', CASE WHEN NOT EXISTS (SELECT 1 FROM public._prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL) THEN 'OK' ELSE 'DUNG' END,
    jsonb_build_object('unfinished_count',(SELECT count(*) FROM public._prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL))
  UNION ALL
  SELECT '10_existing_quantities', CASE WHEN count(*)=3 AND bool_and(numeric_precision=18 AND numeric_scale=3) THEN 'OK' ELSE 'DUNG' END,
    coalesce(jsonb_agg(jsonb_build_object('table',table_name,'precision',numeric_precision,'scale',numeric_scale) ORDER BY table_name),'[]'::jsonb)
  FROM information_schema.columns WHERE table_schema='public' AND table_name IN ('order_items','quotation_items','quotation_request_items') AND column_name='quantity'
  UNION ALL
  SELECT '11_table_counts', 'DOI_CHIEU_BACKUP', jsonb_object_agg(nspname,n)
  FROM (SELECT ns.nspname,count(*) AS n FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace
    WHERE c.relkind IN ('r','p') AND ns.nspname IN ('public','auth','storage','realtime','vault') GROUP BY ns.nspname) x
  UNION ALL
  SELECT '12_baseline_columns', CASE WHEN fingerprint='8c139c67651516d10fc7793c7184c293' AND columns=885 THEN 'OK' ELSE 'DUNG' END,
    jsonb_build_object('expected_fingerprint','8c139c67651516d10fc7793c7184c293','actual_fingerprint',fingerprint,'column_count',columns,'scope','Tên bảng/cột, kiểu, nullability, identity và generated; không kiểm tra giá trị dữ liệu.') FROM baseline_schema
  UNION ALL
  SELECT '13_data_counts', 'DOI_CHIEU_TRUOC_SAU', jsonb_build_object(
      'products',(SELECT count(*) FROM public.products), 'categories',(SELECT count(*) FROM public.categories),
      'users',(SELECT count(*) FROM public.users), 'orders',(SELECT count(*) FROM public.orders),
      'order_items',(SELECT count(*) FROM public.order_items), 'quotation_requests',(SELECT count(*) FROM public.quotation_requests),
      'payment_transactions',(SELECT count(*) FROM public.payment_transactions), 'refunds',(SELECT count(*) FROM public.refunds),
      'inventory_balances',(SELECT count(*) FROM public.inventory_balances), 'inventory_movements',(SELECT count(*) FROM public.inventory_movements),
      'showrooms',(SELECT count(*) FROM public.showrooms), 'helpdesk_tickets',(SELECT count(*) FROM public.helpdesk_tickets),
      'audit_logs',(SELECT count(*) FROM public.audit_logs), 'role_permissions',(SELECT count(*) FROM public.role_permissions),
      'auth_users',(SELECT count(*) FROM auth.users), 'storage_objects',(SELECT count(*) FROM storage.objects))
  UNION ALL
  SELECT '14_migration_baseline', CASE WHEN n=37 AND fingerprint='fe3825ab844b38220f76e21c832ced17' THEN 'OK' ELSE 'DUNG' END,
    jsonb_build_object('count',n,'actual_fingerprint',fingerprint,'expected_fingerprint','fe3825ab844b38220f76e21c832ced17','scope','Tên và checksum của 37 migration đã áp dụng trước migration mục tiêu.') FROM migration_baseline
)
SELECT check_name,status,details FROM checks ORDER BY check_name;
