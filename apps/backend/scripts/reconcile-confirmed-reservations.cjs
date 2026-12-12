// One-shot operator workflow; no HTTP server, scheduler, schema changes, or
// direct edits to reservation rows. --apply is restricted to these three
// individually confirmed test orders. Run --dry-run first.
require('dotenv').config({ quiet: true });
const { createHash } = require('node:crypto');
const { Prisma } = require('../dist/generated/prisma/client');
const { PrismaService } = require('../dist/prisma/prisma.service');
const { OrdersService } = require('../dist/orders/orders.service');
const { lockOrderAndReservation, lockProducts, heldByProduct } = require('../dist/warehouse/local-inventory');

const TARGETS = [
  { id: 'CMID-0cb0d230d7ca48c3946d0a011d2e81e7', reservationId: 'cmwiyy0ri0000t2tl7z9wgf2n', items: [['CMID-OFF-CREDENZA', 1], ['CMID-OFF-DESK-MONO', 1]] },
  { id: 'CMID-1cf25dd55163465c9accf21c8c8221a7', reservationId: 'cmvzbhdhi00008htlw4beanc5', items: [['CMID-OFF-DESK-MONO', 1], ['CMID-OFF-MEET-OAK', 1]] },
  { id: 'CMID-7f005025f03c4d6d81073059371581b4', reservationId: 'cmwbkhhjx0000jktl906h7l3f', items: [['CMID-OFF-DESK-MONO', 1], ['CMID-OFF-MEET-OAK', 1]] },
];
const actor = 'Chủ hệ thống xác nhận qua Codex';
const note = 'Chủ hệ thống xác nhận riêng đơn là dữ liệu kiểm thử, chưa nhận tiền và chưa xuất hàng.';

function fail(message) { throw new Error(message); }
function normalize(items) { return items.map((item) => [item.sku, Number(item.quantity)]).sort((a, b) => a[0].localeCompare(b[0])); }
function stockSnapshot(products) { return products.map((p) => ({ id: p.id, sku: p.sku, stock: p.stock?.toString() ?? null, stockByStore: p.stockByStore })); }

async function reconcileInTransaction(tx, targets, apply) {
  const skus = [...new Set(targets.flatMap((target) => target.items.map(([sku]) => sku)))].sort();
  if (apply) for (const target of [...targets].sort((a, b) => a.id.localeCompare(b.id))) await lockOrderAndReservation(tx, target.id);
  let products = await tx.product.findMany({ where: { sku: { in: skus } }, select: { id: true, sku: true, stock: true, stockByStore: true }, orderBy: { id: 'asc' } });
  if (products.length !== skus.length) fail('Thiếu sản phẩm trong danh sách đối soát.');
  if (apply) {
    await lockProducts(tx, products.map((p) => p.id));
    products = await tx.product.findMany({ where: { sku: { in: skus } }, select: { id: true, sku: true, stock: true, stockByStore: true }, orderBy: { id: 'asc' } });
  }
  const before = stockSnapshot(products);
  const beforeHeld = await heldByProduct(tx, products.map((p) => p.id));
  for (const target of targets) {
    const order = await tx.order.findUnique({ where: { id: target.id }, include: { items: true, warehouseReservation: true, paymentTransactions: true, refunds: true, warehouseOutboundRequest: true } });
    if (!order || order.status !== 'CANCELLED' || order.paymentStatus !== 'PENDING' || order.paymentMethod !== 'BANK_TRANSFER' || !order.legacyPaymentReviewRequired) fail(`Trạng thái đơn ${target.id} đã thay đổi; dừng đối soát.`);
    const hold = order.warehouseReservation;
    if (!hold || hold.id !== target.reservationId || hold.source !== 'LOCAL' || hold.status !== 'RESERVED' || !hold.expiresAt || hold.expiresAt > new Date()) fail(`Reservation ${target.id} không khớp hoặc chưa hết hạn.`);
    if (JSON.stringify(normalize(order.items)) !== JSON.stringify(target.items.map(([sku, quantity]) => [sku, quantity]).sort((a, b) => a[0].localeCompare(b[0])))) fail(`Chi tiết sản phẩm đơn ${target.id} không khớp.`);
    if (order.paymentTransactions.length || order.refunds.length || order.warehouseOutboundRequest || await tx.cassoWebhookEvent.count({ where: { orderId: target.id } })) fail(`Đơn ${target.id} có chứng từ thanh toán, hoàn tiền hoặc xuất kho cần đối soát lại.`);
    const [ledger] = await tx.$queryRaw`SELECT count(*)::int AS count FROM inventory_movements WHERE order_id = ${target.id}`;
    if (ledger.count !== 0) fail(`Đơn ${target.id} có chuyển động tồn kho cũ, cần đối soát lại.`);
  }
  if (!apply) return { mode: 'dry-run', orders: targets.map((t) => t.id), products: before, held: Object.fromEntries([...beforeHeld].map(([id, q]) => [id, q.toString()])) };

  // Use the public order status workflow on the already-locked transaction.
  // This is a one-off operator call, not a second running backend server.
  const scopedPrisma = { $transaction: async (operation) => operation(tx) };
  const service = new OrdersService(scopedPrisma);
  for (const target of targets) {
    await service.updateStatus(target.id, { status: 'CANCELLED', note }, actor, false);
    await tx.auditLog.create({ data: { action: 'order.legacy-reconciliation.confirmed', module: 'orders', entityType: 'order', entityId: target.id, beforeData: { status: 'CANCELLED', paymentStatus: 'PENDING', reservationStatus: 'RESERVED' }, afterData: { status: 'CANCELLED', paymentStatus: 'FAILED', reservationStatus: 'RELEASED', confirmation: note, actor } } });
    const order = await tx.order.findUniqueOrThrow({ where: { id: target.id }, include: { warehouseReservation: true } });
    if (order.status !== 'CANCELLED' || order.paymentStatus !== 'FAILED' || order.legacyPaymentReviewRequired || order.warehouseReservation?.status !== 'RELEASED') fail(`Hậu kiểm đơn ${target.id} không đạt.`);
  }
  const afterProducts = await tx.product.findMany({ where: { sku: { in: skus } }, select: { id: true, sku: true, stock: true, stockByStore: true }, orderBy: { id: 'asc' } });
  const after = stockSnapshot(afterProducts);
  if (JSON.stringify(before) !== JSON.stringify(after)) fail('Tồn kho vật lý hoặc phân bổ cửa hàng đã thay đổi; rollback.');
  const afterHeld = await heldByProduct(tx, afterProducts.map((p) => p.id));
  const expectedRelease = new Map();
  for (const target of targets) for (const [sku, quantity] of target.items) expectedRelease.set(sku, (expectedRelease.get(sku) ?? 0) + quantity);
  const result = afterProducts.map((product) => {
    const oldHeld = beforeHeld.get(product.id) ?? new Prisma.Decimal(0);
    const newHeld = afterHeld.get(product.id) ?? new Prisma.Decimal(0);
    if (!oldHeld.minus(newHeld).equals(expectedRelease.get(product.sku))) fail(`Số lượng giữ ${product.sku} thay đổi ngoài phạm vi; rollback.`);
    return { sku: product.sku, onHand: product.stock?.toString() ?? null, reserved: newHeld.toString(), available: new Prisma.Decimal(product.stock ?? 0).minus(newHeld).toString() };
  });
  return { mode: 'applied', orders: targets.map((target) => target.id), products: result };
}

async function main() {
  const mode = process.argv[2];
  if (!['--dry-run', '--apply'].includes(mode)) fail('Chỉ dùng --dry-run hoặc --apply.');
  const databaseUrl = new URL(process.env.DATABASE_URL || '');
  const directUrl = new URL(process.env.DIRECT_URL || '');
  const identity = (url) => createHash('sha256').update([url.hostname, url.port, url.pathname, decodeURIComponent(url.username)].join('|')).digest('hex');
  if (identity(databaseUrl) !== 'cd539219abecbeb05676da4a54992c1027478dbfc9ae86661db727e98a6d17c1' || identity(databaseUrl) !== identity(directUrl) || !databaseUrl.hostname.endsWith('.pooler.supabase.com')) fail('Database cấu hình không khớp Supabase đã đối soát.');
  const prisma = new PrismaService();
  try {
    const result = await prisma.$transaction(async (tx) => {
      if (mode === '--dry-run') await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      return reconcileInTransaction(tx, TARGETS, mode === '--apply');
    }, { maxWait: 15000, timeout: 30000 });
    console.log(JSON.stringify(result, null, 2));
  } finally { await prisma.$disconnect(); }
}
if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; });
module.exports = { reconcileInTransaction };
