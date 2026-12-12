// Read-only inventory reconciliation. Run from apps/backend with the existing
// DATABASE_URL or DIRECT_URL and the configured, verified PostgreSQL CA.
require('dotenv').config({ quiet: true });
const { Client } = require('pg');
const { withVerifiedPostgresTls } = require('../dist/config/postgres-ssl');

async function main() {
  const connectionString = process.env.DIRECT_URL || process.env.DATABASE_URL;
  if (!connectionString) throw new Error('Missing PostgreSQL connection URL.');
  const client = new Client({ connectionString: withVerifiedPostgresTls(connectionString), connectionTimeoutMillis: 10000 });
  await client.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query("SET LOCAL statement_timeout = '30s'");
    const queries = {
      holds: `SELECT p.id AS product_id, p.sku, p.name, p.stock AS on_hand, p."stockByStore" AS stock_by_store,
        r.id AS reservation_id, o.id AS order_id, o.status AS order_status, o."paymentStatus" AS payment_status,
        o."paymentMethod" AS payment_method, oi.quantity, r.source, r.status AS reservation_status,
        r.expires_at, r.created_at, r.updated_at
        FROM warehouse_reservations r JOIN orders o ON o.id=r.order_id
        JOIN order_items oi ON oi."orderId"=o.id JOIN products p ON p.id=oi."productId"
        WHERE r.source='LOCAL' AND r.status='RESERVED' ORDER BY p.sku,o.id`,
      requested_products: `SELECT id,sku,name,stock,"stockByStore" FROM products WHERE sku IN ('CMID-OFF-MEET-OAK','CMID-OFF-DESK-MONO','CMID-OFF-CREDENZA') ORDER BY sku`,
      terminal_reservations: `SELECT o.id AS order_id,o.status AS order_status,o."paymentStatus" AS payment_status,o."paymentMethod" AS payment_method,r.source,r.status AS reservation_status,r.expires_at
        FROM orders o JOIN warehouse_reservations r ON r.order_id=o.id
        WHERE o.status IN ('CANCELLED','COMPLETED','RETURNED') AND r.status='RESERVED' ORDER BY o.id`,
      expired_reservations: `SELECT o.id AS order_id,o.status AS order_status,o."paymentStatus" AS payment_status,r.source,r.status AS reservation_status,r.expires_at
        FROM orders o JOIN warehouse_reservations r ON r.order_id=o.id
        WHERE r.status='RESERVED' AND r.expires_at < CURRENT_TIMESTAMP ORDER BY r.expires_at`,
      completed_payment_anomalies: `SELECT id,status,"paymentStatus" AS payment_status,"paymentMethod" AS payment_method FROM orders WHERE status='COMPLETED' AND "paymentStatus" <> 'PAID' ORDER BY id`,
      completed_anomaly_evidence: `SELECT o.id,o.status,o."paymentStatus" AS payment_status,o."paymentMethod" AS payment_method,o.total,o."refundedAmount" AS refunded_amount,
        (SELECT jsonb_agg(jsonb_build_object('provider',p.provider,'status',p.status,'amount',p.amount,'createdAt',p."createdAt") ORDER BY p."createdAt") FROM payment_transactions p WHERE p."orderId"=o.id) AS payments,
        (SELECT jsonb_agg(jsonb_build_object('status',f.status,'amount',f.amount) ORDER BY f."createdAt") FROM refunds f WHERE f."orderId"=o.id) AS refunds,
        (SELECT jsonb_agg(jsonb_build_object('outcome',c.outcome,'amount',c.amount) ORDER BY c.received_at) FROM casso_webhook_events c WHERE c.order_id=o.id) AS casso_events,
        (SELECT jsonb_agg(jsonb_build_object('from',h."fromStatus",'to',h."toStatus",'at',h."createdAt") ORDER BY h."createdAt") FROM order_status_history h WHERE h."orderId"=o.id) AS status_history
        FROM orders o WHERE o.status='COMPLETED' AND o."paymentStatus" IN ('PENDING','FAILED') ORDER BY o.id`,
      paid_unconsumed: `SELECT o.id,o.status,o."paymentStatus" AS payment_status,o."paymentMethod" AS payment_method,r.source,r.status AS reservation_status
        FROM orders o LEFT JOIN warehouse_reservations r ON r.order_id=o.id
        WHERE o."paymentStatus"='PAID' AND (r.status IS NULL OR r.status <> 'CONSUMED') ORDER BY o.id`,
      reservations_summary: `SELECT source,status,count(*)::int AS count FROM warehouse_reservations GROUP BY source,status ORDER BY source,status`,
      orphan_reservations: `SELECT r.id,r.order_id,r.source,r.status FROM warehouse_reservations r LEFT JOIN orders o ON o.id=r.order_id WHERE o.id IS NULL`,
      stock_shortages: `SELECT p.sku,p.stock AS on_hand,SUM(oi.quantity) AS reserved FROM products p JOIN order_items oi ON oi."productId"=p.id JOIN orders o ON o.id=oi."orderId" JOIN warehouse_reservations r ON r.order_id=o.id WHERE r.source='LOCAL' AND r.status='RESERVED' GROUP BY p.id,p.sku,p.stock HAVING COALESCE(p.stock,0) < SUM(oi.quantity) ORDER BY p.sku`,
      inactive_or_missing_stores: `SELECT p.sku,stock.item->>'storeId' AS store_id,stock.item->>'quantity' AS on_hand,s.status FROM products p CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(p."stockByStore")='array' THEN p."stockByStore" ELSE '[]'::jsonb END) stock(item) LEFT JOIN showrooms s ON s.id=stock.item->>'storeId' WHERE s.id IS NULL OR s.status <> 'ACTIVE' ORDER BY p.sku`,
      order_summary: `SELECT status,"paymentStatus" AS payment_status,count(*)::int AS count FROM orders GROUP BY status,"paymentStatus" ORDER BY status,"paymentStatus"`,
      legacy_ledger: `SELECT 'inventory_balances' AS table_name,count(*)::int AS count FROM inventory_balances UNION ALL SELECT 'inventory_movements',count(*)::int FROM inventory_movements UNION ALL SELECT 'inventory_reservations',count(*)::int FROM inventory_reservations UNION ALL SELECT 'inventory_reservation_items',count(*)::int FROM inventory_reservation_items`,
      legacy_movements: `SELECT type,count(*)::int AS count FROM inventory_movements GROUP BY type ORDER BY type`,
      affected_order_evidence: `SELECT o.id AS order_id,o.status,o."paymentStatus" AS payment_status,o."paymentMethod" AS payment_method,o.legacy_payment_review_required,
        o."refundedAmount" AS refunded_amount,
        (SELECT jsonb_agg(jsonb_build_object('status',p.status,'provider',p.provider,'amount',p.amount) ORDER BY p."createdAt") FROM payment_transactions p WHERE p."orderId"=o.id) AS payments,
        (SELECT jsonb_agg(jsonb_build_object('outcome',c.outcome,'amount',c.amount) ORDER BY c.received_at) FROM casso_webhook_events c WHERE c.order_id=o.id) AS casso_events,
        (SELECT jsonb_agg(jsonb_build_object('from',h."fromStatus",'to',h."toStatus",'at',h."createdAt") ORDER BY h."createdAt") FROM order_status_history h WHERE h."orderId"=o.id) AS status_history,
        (SELECT count(*)::int FROM inventory_movements m WHERE m.order_id=o.id) AS ledger_movements,
        (SELECT jsonb_agg(jsonb_build_object('status',w.status)) FROM warehouse_outbound_requests w WHERE w.order_id=o.id) AS outbound_requests
        FROM orders o WHERE o.id IN ('CMID-0cb0d230d7ca48c3946d0a011d2e81e7','CMID-1cf25dd55163465c9accf21c8c8221a7','CMID-7f005025f03c4d6d81073059371581b4','CMID-a8438dc716c64ed886bd27a90dcb2de4') ORDER BY o.id`,
      return_and_refund_evidence: `SELECT o.id AS order_id,o.status,o."paymentStatus" AS payment_status,o."refundedAmount" AS refunded_amount,r.source,r.status AS reservation_status,
        (SELECT count(*)::int FROM refunds f WHERE f."orderId"=o.id AND f.status='COMPLETED') AS completed_refunds,
        (SELECT count(*)::int FROM inventory_movements m WHERE m.order_id=o.id AND m.type='COMMIT') AS ledger_commits,
        (SELECT count(*)::int FROM inventory_movements m WHERE m.order_id=o.id AND m.type='RETURN') AS ledger_returns
        FROM orders o LEFT JOIN warehouse_reservations r ON r.order_id=o.id
        WHERE o.status='RETURNED' OR o."paymentStatus" IN ('REFUNDED','PARTIALLY_REFUNDED') ORDER BY o.id`,
    };
    const result = {};
    for (const [name, sql] of Object.entries(queries)) result[name] = (await client.query(sql)).rows;
    console.log(JSON.stringify(result, null, 2));
    await client.query('ROLLBACK');
  } finally { await client.end(); }
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
