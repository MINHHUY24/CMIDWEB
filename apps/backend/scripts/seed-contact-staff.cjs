const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { parse } = require('dotenv');
const { AdminAccessController } = require('../dist/auth/admin-access.controller');
const { grantsPermission } = require('../dist/auth/guards/permissions.guard');
const { PrismaService } = require('../dist/prisma/prisma.service');

const staff = [
  ['thanhdat', 'Nguyễn Thành Đạt'],
  ['hoangphuc', 'Trần Hoàng Phúc'],
  ['thaonguyen', 'Lê Thảo Nguyên'],
  ['ngocanh', 'Phạm Ngọc Anh'],
  ['minhkhang', 'Võ Minh Khang'],
  ['quynhnhu', 'Đặng Quỳnh Như'],
  ['thanhtung', 'Bùi Thanh Tùng'],
  ['khanhlinh', 'Nguyễn Khánh Linh'],
  ['quocbao', 'Trương Quốc Bảo'],
  ['minhthu', 'Phan Minh Thư'],
];
const internalDomain = '@cmid.com.vn';
const roleCode = 'SALES_STAFF';

function getDatabaseUrl() {
  if (process.argv.slice(2).includes('--configured-database')) {
    const config = parse(readFileSync(resolve(__dirname, '../.env')));
    const url = new URL(config.DATABASE_URL ?? '');
    assert(['postgres:', 'postgresql:'].includes(url.protocol));
    return url;
  }

  const url = new URL(process.env.CMID_CONTACT_DEV_DATABASE_URL ?? '');
  assert(['postgres:', 'postgresql:'].includes(url.protocol));
  assert.equal(url.hostname, '127.0.0.1');
  assert(/^\/cmid_contact_dev_[a-z0-9_]+$/.test(url.pathname));
  assert.equal(url.search, '', 'Dùng URL trực tiếp tới PostgreSQL development cục bộ.');
  return url;
}

async function seed() {
  const url = getDatabaseUrl();
  process.env.DATABASE_URL = url.toString();
  const prisma = new PrismaService();
  try {
    return await prisma.$transaction(async (tx) => {
      const [database] = await tx.$queryRaw`SELECT current_database() AS name`;
      assert.equal(database.name, decodeURIComponent(url.pathname.slice(1)));
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(20261202, 10)::text`;
      const role = await tx.role.findUniqueOrThrow({
        where: { code: roleCode },
        select: { permissions: { select: { permission: { select: { code: true } } } } },
      });
      const allows = (code) => role.permissions.some(({ permission }) => grantsPermission(permission.code, code));
      for (const code of ['admin.access', 'quotation.view', 'quotation.update']) assert(allows(code));
      for (const code of ['user.manage', 'role.manage', 'helpdesk.manage', 'inquiry.assign']) assert(!allows(code));

      const admin = await tx.user.findUniqueOrThrow({
        where: { email: 'admin@cmid.com.vn' },
        select: { id: true, role: true, email: true, isActive: true },
      });
      assert(admin.isActive && admin.role === 'SUPER_ADMIN');
      const access = new AdminAccessController(tx);
      let created = 0;
      const users = [];
      for (const [username, fullName] of staff) {
        const email = username + internalDomain;
        const existing = await tx.user.findUnique({
          where: { email },
          select: { id: true, fullName: true, isActive: true, role: true },
        });
        if (existing) {
          assert(existing.fullName === fullName && existing.role === roleCode && existing.isActive,
            `Tài khoản ${email} đã tồn tại với thông tin khác.`);
          users.push({ id: String(existing.id), email, fullName });
          continue;
        }
        const { user } = await access.createUser({
          username, fullName, roleCode, isActive: true,
          password: 'Cm1!' + randomBytes(24).toString('base64url'),
        }, admin);
        users.push({ id: user.id, email: user.email, fullName });
        created += 1;
      }
      return { created, users };
    }, { timeout: 30_000 });
  } finally {
    await prisma.$disconnect();
  }
}

seed()
  .then((result) => console.log(JSON.stringify(result, null, 2)))
  .catch((error) => {
    console.error('Seed nhân viên liên hệ thất bại.', error.code ?? error.name);
    process.exitCode = 1;
  });
