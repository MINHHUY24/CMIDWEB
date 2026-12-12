-- CMID: kiểm tra chỉ đọc SAU 02; không đánh dấu migration đã áp dụng.
-- Dừng nếu dòng nào có trạng thái DUNG; DOI_CHIEU và CHUA_GHI_NHAN cần kiểm tra thủ công.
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
), expected(table_name,column_name,type_name,required,default_expression) AS (
  VALUES ('products','isComparable','boolean',true,'true'),
         ('products','materialCalculatorEnabled','boolean',true,'false'),
         ('products','materialCalculatorConfig','jsonb',false,NULL::text),
         ('quotation_requests','request_key','text',false,NULL::text),
         ('quotation_requests','request_hash','text',false,NULL::text)
), actual AS (
  SELECT n.nspname AS schema_name,t.relname AS table_name,a.attname AS column_name,
    format_type(a.atttypid,a.atttypmod) AS type_name,a.attnotnull AS required,
    pg_get_expr(d.adbin,d.adrelid) AS default_expression
  FROM pg_attribute a JOIN pg_class t ON t.oid=a.attrelid JOIN pg_namespace n ON n.oid=t.relnamespace
  LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
  WHERE a.attnum>0 AND NOT a.attisdropped AND n.nspname='public'
), columns_check AS (
  SELECT e.*,a.column_name IS NOT NULL AS found,a.type_name AS actual_type,a.required AS actual_required,
    a.default_expression AS actual_default,
    a.column_name IS NOT NULL AND a.type_name=e.type_name AND a.required=e.required
      AND a.default_expression IS NOT DISTINCT FROM e.default_expression AS valid
  FROM expected e LEFT JOIN actual a ON a.table_name=e.table_name AND a.column_name=e.column_name
), idx AS (
  SELECT i.indisunique,i.indisvalid,i.indisready,i.indnullsnotdistinct,i.indpred IS NULL AS no_predicate,
    i.indexprs IS NULL AS no_expressions,i.indnkeyatts,i.indnatts,am.amname AS access_method,
    (SELECT bool_and(option_value=0) FROM unnest(i.indoption::smallint[]) option_value) AS default_ordering,
    (SELECT bool_and(op.opcdefault) FROM unnest(i.indclass::oid[]) op_oid JOIN pg_opclass op ON op.oid=op_oid) AS default_opclasses,
    (SELECT bool_and(collation_oid=a.attcollation) FROM unnest(i.indkey::smallint[],i.indcollation::oid[]) k(attnum,collation_oid)
      JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=k.attnum) AS default_collations,
    i.indrelid=to_regclass('public.quotation_requests') AS correct_table,
    ARRAY(SELECT a.attname::text FROM unnest(i.indkey::smallint[]) WITH ORDINALITY k(attnum,pos)
      JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=k.attnum WHERE k.pos<=i.indnkeyatts ORDER BY k.pos) AS key_columns,
    pg_get_indexdef(i.indexrelid) AS definition
  FROM pg_index i JOIN pg_class ic ON ic.oid=i.indexrelid JOIN pg_am am ON am.oid=ic.relam
  WHERE i.indexrelid=to_regclass('public.quotation_requests_customer_id_request_key_key')
), ledger(table_name) AS (
  VALUES ('inventory_balances'),('inventory_movements'),('inventory_reservations'),('inventory_reservation_items')
), checks AS (
  SELECT '01_columns' AS check_name, CASE WHEN count(*)=5 AND bool_and(valid) THEN 'OK' ELSE 'DUNG' END AS status,
    jsonb_agg(jsonb_build_object('table',table_name,'column',column_name,'valid',valid,
      'actual_type',actual_type,'not_null',actual_required,'default',actual_default) ORDER BY table_name,column_name) AS details
  FROM columns_check
  UNION ALL
  SELECT '02_index', CASE WHEN EXISTS (SELECT 1 FROM idx WHERE indisunique AND indisvalid AND indisready AND NOT indnullsnotdistinct
      AND no_predicate AND no_expressions AND indnkeyatts=2 AND indnatts=2 AND access_method='btree'
      AND default_ordering AND default_opclasses AND default_collations
      AND correct_table AND key_columns=ARRAY['customer_id','request_key']::text[])
      THEN 'OK' ELSE 'DUNG' END,
    jsonb_build_object('index','quotation_requests_customer_id_request_key_key','definition',(SELECT definition FROM idx),
      'valid',(SELECT indisvalid FROM idx),'ready',(SELECT indisready FROM idx))
  UNION ALL
  SELECT '03_legacy_ledger', CASE WHEN bool_and(to_regclass('public.'||table_name) IS NOT NULL) THEN 'OK' ELSE 'DUNG' END,
    jsonb_object_agg(table_name,to_regclass('public.'||table_name) IS NOT NULL) FROM ledger
  UNION ALL
  SELECT '04_legacy_order_key', CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='orders' AND column_name='idempotency_key') THEN 'OK' ELSE 'DUNG' END,
    jsonb_build_object('column','orders.idempotency_key')
  UNION ALL
  SELECT '05_existing_quantities', CASE WHEN count(*)=3 AND bool_and(numeric_precision=18 AND numeric_scale=3) THEN 'OK' ELSE 'DUNG' END,
    coalesce(jsonb_agg(jsonb_build_object('table',table_name,'precision',numeric_precision,'scale',numeric_scale) ORDER BY table_name),'[]'::jsonb)
  FROM information_schema.columns WHERE table_schema='public' AND table_name IN ('order_items','quotation_items','quotation_request_items') AND column_name='quantity'
  UNION ALL
  SELECT '06_legacy_migration', CASE WHEN EXISTS (SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261018100000_add_manual_inventory_ledger'
      AND checksum='55f6833341a4e6136b8c0af048b6cf4d993b1b3c1e9f9a5de0b0675693df5dd2' AND finished_at IS NOT NULL AND rolled_back_at IS NULL) THEN 'OK' ELSE 'DUNG' END,
    jsonb_build_object('migration','20261018100000_add_manual_inventory_ledger')
  UNION ALL
  SELECT '07_target_history', CASE WHEN EXISTS (SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261210120000_product_planning_config' AND rolled_back_at IS NULL
        AND (finished_at IS NULL OR checksum <> '001bb99b110117fe9a6d7c2e3bfb39ab870e21307fbcd01dec2b633ab72cb016')) THEN 'DUNG'
      WHEN EXISTS (SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261210120000_product_planning_config' AND finished_at IS NOT NULL AND rolled_back_at IS NULL
        AND checksum='001bb99b110117fe9a6d7c2e3bfb39ab870e21307fbcd01dec2b633ab72cb016') THEN 'DA_GHI_NHAN'
      WHEN EXISTS (SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261210120000_product_planning_config' AND rolled_back_at IS NULL) THEN 'DUNG'
      ELSE 'CHUA_GHI_NHAN' END,
    jsonb_build_object('migration','20261210120000_product_planning_config','expected_file_sha256','001bb99b110117fe9a6d7c2e3bfb39ab870e21307fbcd01dec2b633ab72cb016',
      'instruction','CHUA_GHI_NHAN là bình thường sau SQL Editor; chưa chạy migrate deploy. Cần xác minh rồi mới quyết định migrate resolve.')
  UNION ALL
  SELECT '08_table_counts', 'DOI_CHIEU_BACKUP', jsonb_object_agg(nspname,n)
  FROM (SELECT ns.nspname,count(*) AS n FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace
    WHERE c.relkind IN ('r','p') AND ns.nspname IN ('public','auth','storage','realtime','vault') GROUP BY ns.nspname) x
  UNION ALL
  SELECT '09_baseline_columns', CASE WHEN fingerprint='8c139c67651516d10fc7793c7184c293' AND columns=885 THEN 'OK' ELSE 'DUNG' END,
    jsonb_build_object('expected_fingerprint','8c139c67651516d10fc7793c7184c293','actual_fingerprint',fingerprint,'column_count',columns,'scope','So sánh 885 cột cũ; 5 cột mới được kiểm tra riêng.') FROM baseline_schema
  UNION ALL
  SELECT '10_data_counts', 'DOI_CHIEU_TRUOC_SAU', jsonb_build_object(
      'products',(SELECT count(*) FROM public.products), 'categories',(SELECT count(*) FROM public.categories),
      'users',(SELECT count(*) FROM public.users), 'orders',(SELECT count(*) FROM public.orders),
      'order_items',(SELECT count(*) FROM public.order_items), 'quotation_requests',(SELECT count(*) FROM public.quotation_requests),
      'payment_transactions',(SELECT count(*) FROM public.payment_transactions), 'refunds',(SELECT count(*) FROM public.refunds),
      'inventory_balances',(SELECT count(*) FROM public.inventory_balances), 'inventory_movements',(SELECT count(*) FROM public.inventory_movements),
      'showrooms',(SELECT count(*) FROM public.showrooms), 'helpdesk_tickets',(SELECT count(*) FROM public.helpdesk_tickets),
      'audit_logs',(SELECT count(*) FROM public.audit_logs), 'role_permissions',(SELECT count(*) FROM public.role_permissions),
      'auth_users',(SELECT count(*) FROM auth.users), 'storage_objects',(SELECT count(*) FROM storage.objects))
  UNION ALL
  SELECT '11_migration_baseline', CASE WHEN n=37 AND fingerprint='fe3825ab844b38220f76e21c832ced17' THEN 'OK' ELSE 'DUNG' END,
    jsonb_build_object('count',n,'actual_fingerprint',fingerprint,'expected_fingerprint','fe3825ab844b38220f76e21c832ced17','scope','Tên và checksum của 37 migration đã áp dụng trước migration mục tiêu.') FROM migration_baseline
)
SELECT check_name,status,details FROM checks ORDER BY check_name;
