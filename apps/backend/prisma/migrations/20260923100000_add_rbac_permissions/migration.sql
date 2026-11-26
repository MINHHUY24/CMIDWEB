-- Replace the initial fixed enum with role records, so permission management can add roles later.
ALTER TABLE "users" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "users"
  ALTER COLUMN "role" TYPE TEXT
  USING (
    CASE "role"::text
      WHEN 'SALES' THEN 'SALES_STAFF'
      WHEN 'CONTENT_ADMIN' THEN 'CONTENT_MANAGER'
      ELSE "role"::text
    END
  );
DROP TYPE "UserRole";
ALTER TABLE "users" ALTER COLUMN "role" SET DEFAULT 'CUSTOMER'::TEXT;

CREATE TABLE "roles" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "isSystem" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "roles_code_key" ON "roles"("code");

CREATE TABLE "permissions" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "group_name" TEXT NOT NULL,
  "description" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "permissions_code_key" ON "permissions"("code");

CREATE TABLE "role_permissions" (
  "roleId" TEXT NOT NULL,
  "permissionId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("roleId", "permissionId")
);
CREATE INDEX "role_permissions_permissionId_idx" ON "role_permissions"("permissionId");

ALTER TABLE "users" ADD COLUMN "role_id" TEXT;

CREATE TABLE "audit_logs" (
  "id" TEXT NOT NULL,
  "actor_id" INTEGER,
  "actor_email" TEXT,
  "action" TEXT NOT NULL,
  "module" TEXT NOT NULL,
  "entity_type" TEXT,
  "entity_id" TEXT,
  "before_data" JSONB,
  "after_data" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "audit_logs_actor_id_idx" ON "audit_logs"("actor_id");
CREATE INDEX "audit_logs_module_created_at_idx" ON "audit_logs"("module", "created_at");

INSERT INTO "roles" ("id", "code", "name", "description", "updatedAt") VALUES
  ('role_customer', 'CUSTOMER', 'Khách hàng', 'Mua hàng và quản lý hồ sơ cá nhân.', CURRENT_TIMESTAMP),
  ('role_sales_staff', 'SALES_STAFF', 'Nhân viên kinh doanh', 'Xử lý khách hàng, báo giá và đơn hàng được giao.', CURRENT_TIMESTAMP),
  ('role_sales_manager', 'SALES_MANAGER', 'Trưởng phòng kinh doanh', 'Quản lý toàn bộ hoạt động và hiệu suất phòng kinh doanh.', CURRENT_TIMESTAMP),
  ('role_content_staff', 'CONTENT_STAFF', 'Nhân viên Content/Marketing', 'Quản lý nội dung và dữ liệu sản phẩm chưa xuất bản.', CURRENT_TIMESTAMP),
  ('role_content_manager', 'CONTENT_MANAGER', 'Trưởng phòng Content/Marketing', 'Duyệt và xuất bản nội dung website.', CURRENT_TIMESTAMP),
  ('role_warehouse_staff', 'WAREHOUSE_STAFF', 'Nhân viên kho', 'Theo dõi tồn kho và xử lý yêu cầu xuất kho.', CURRENT_TIMESTAMP),
  ('role_accountant', 'ACCOUNTANT', 'Nhân viên kế toán', 'Theo dõi thanh toán, đối soát và doanh thu.', CURRENT_TIMESTAMP),
  ('role_manager', 'MANAGER', 'Ban quản lý', 'Xem và giám sát dữ liệu vận hành.', CURRENT_TIMESTAMP),
  ('role_it_admin', 'IT_ADMIN', 'Quản trị IT', 'Quản lý tài khoản, quyền, log và cấu hình kỹ thuật.', CURRENT_TIMESTAMP),
  ('role_super_admin', 'SUPER_ADMIN', 'Quản trị cao nhất', 'Toàn quyền hệ thống.', CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO UPDATE SET "name" = EXCLUDED."name", "description" = EXCLUDED."description", "updatedAt" = CURRENT_TIMESTAMP;

INSERT INTO "permissions" ("id", "code", "name", "group_name", "updatedAt") VALUES
  ('perm_all', '*', 'Toàn quyền hệ thống', 'Hệ thống', CURRENT_TIMESTAMP),
  ('perm_admin_access', 'admin.access', 'Truy cập quản trị', 'Hệ thống', CURRENT_TIMESTAMP),
  ('perm_dashboard_view', 'dashboard.view', 'Xem Dashboard', 'Tổng quan', CURRENT_TIMESTAMP),
  ('perm_report_view', 'report.view', 'Xem báo cáo', 'Báo cáo', CURRENT_TIMESTAMP),
  ('perm_sales_performance_view', 'sales.performance.view', 'Xem hiệu suất kinh doanh', 'Báo cáo', CURRENT_TIMESTAMP),
  ('perm_customer_view', 'customer.view', 'Xem khách hàng', 'Kinh doanh', CURRENT_TIMESTAMP),
  ('perm_customer_manage', 'customer.manage', 'Quản lý khách hàng', 'Kinh doanh', CURRENT_TIMESTAMP),
  ('perm_quotation_view', 'quotation.view', 'Xem báo giá', 'Kinh doanh', CURRENT_TIMESTAMP),
  ('perm_quotation_create', 'quotation.create', 'Tạo báo giá', 'Kinh doanh', CURRENT_TIMESTAMP),
  ('perm_quotation_update', 'quotation.update', 'Cập nhật báo giá', 'Kinh doanh', CURRENT_TIMESTAMP),
  ('perm_quotation_approve', 'quotation.approve', 'Duyệt báo giá/chiết khấu', 'Kinh doanh', CURRENT_TIMESTAMP),
  ('perm_order_view', 'order.view', 'Xem đơn hàng', 'Kinh doanh', CURRENT_TIMESTAMP),
  ('perm_order_create', 'order.create', 'Tạo đơn hàng', 'Kinh doanh', CURRENT_TIMESTAMP),
  ('perm_order_update', 'order.update', 'Cập nhật trạng thái đơn', 'Kinh doanh', CURRENT_TIMESTAMP),
  ('perm_order_cancel', 'order.cancel', 'Hủy đơn hàng', 'Kinh doanh', CURRENT_TIMESTAMP),
  ('perm_product_view', 'product.view', 'Xem sản phẩm', 'Sản phẩm & Nội dung', CURRENT_TIMESTAMP),
  ('perm_product_create', 'product.create', 'Tạo sản phẩm', 'Sản phẩm & Nội dung', CURRENT_TIMESTAMP),
  ('perm_product_update', 'product.update', 'Cập nhật sản phẩm', 'Sản phẩm & Nội dung', CURRENT_TIMESTAMP),
  ('perm_product_delete', 'product.delete', 'Xóa sản phẩm', 'Sản phẩm & Nội dung', CURRENT_TIMESTAMP),
  ('perm_product_publish', 'product.publish', 'Xuất bản sản phẩm', 'Sản phẩm & Nội dung', CURRENT_TIMESTAMP),
  ('perm_category_manage', 'category.manage', 'Quản lý danh mục', 'Sản phẩm & Nội dung', CURRENT_TIMESTAMP),
  ('perm_brand_manage', 'brand.manage', 'Quản lý thương hiệu', 'Sản phẩm & Nội dung', CURRENT_TIMESTAMP),
  ('perm_media_manage', 'media.manage', 'Quản lý hình ảnh', 'Sản phẩm & Nội dung', CURRENT_TIMESTAMP),
  ('perm_model_manage', 'model.manage', 'Quản lý model 3D', 'Sản phẩm & Nội dung', CURRENT_TIMESTAMP),
  ('perm_content_manage', 'content.manage', 'Quản lý nội dung website', 'Sản phẩm & Nội dung', CURRENT_TIMESTAMP),
  ('perm_content_publish', 'content.publish', 'Duyệt/Xuất bản nội dung', 'Sản phẩm & Nội dung', CURRENT_TIMESTAMP),
  ('perm_inventory_view', 'inventory.view', 'Xem tồn kho', 'Kho', CURRENT_TIMESTAMP),
  ('perm_inventory_update', 'inventory.update', 'Cập nhật tồn kho', 'Kho', CURRENT_TIMESTAMP),
  ('perm_warehouse_reserve', 'warehouse.reserve', 'Tạo Reserve/Release Request', 'Kho', CURRENT_TIMESTAMP),
  ('perm_warehouse_outbound', 'warehouse.outbound', 'Tạo Outbound Request', 'Kho', CURRENT_TIMESTAMP),
  ('perm_payment_view', 'payment.view', 'Xem thanh toán', 'Kế toán', CURRENT_TIMESTAMP),
  ('perm_payment_update', 'payment.update', 'Cập nhật thanh toán', 'Kế toán', CURRENT_TIMESTAMP),
  ('perm_user_manage', 'user.manage', 'Quản lý người dùng', 'Hệ thống', CURRENT_TIMESTAMP),
  ('perm_role_manage', 'role.manage', 'Quản lý vai trò', 'Hệ thống', CURRENT_TIMESTAMP),
  ('perm_permission_manage', 'permission.manage', 'Quản lý phân quyền', 'Hệ thống', CURRENT_TIMESTAMP),
  ('perm_audit_view', 'audit.view', 'Xem Audit Log', 'Hệ thống', CURRENT_TIMESTAMP),
  ('perm_integration_view', 'integration.view', 'Xem Integration Log', 'Hệ thống', CURRENT_TIMESTAMP),
  ('perm_integration_retry', 'integration.retry', 'Retry đồng bộ tích hợp', 'Hệ thống', CURRENT_TIMESTAMP),
  ('perm_settings_manage', 'settings.manage', 'Quản lý cấu hình hệ thống', 'Hệ thống', CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO UPDATE SET "name" = EXCLUDED."name", "group_name" = EXCLUDED."group_name", "updatedAt" = CURRENT_TIMESTAMP;

UPDATE "users" AS u SET "role_id" = r."id" FROM "roles" AS r WHERE r."code" = u."role";
CREATE INDEX "users_role_id_idx" ON "users"("role_id");
ALTER TABLE "users" ADD CONSTRAINT "users_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id" FROM "roles" r CROSS JOIN "permissions" p
WHERE (r."code" = 'SUPER_ADMIN' AND p."code" = '*')
   OR (r."code" = 'CUSTOMER' AND p."code" IN ('product.view', 'order.create', 'quotation.create'))
   OR (r."code" = 'SALES_STAFF' AND p."code" IN ('admin.access', 'customer.view', 'quotation.view', 'quotation.create', 'quotation.update', 'order.view', 'order.create', 'order.update', 'inventory.view', 'warehouse.reserve', 'warehouse.outbound'))
   OR (r."code" = 'SALES_MANAGER' AND p."code" IN ('admin.access', 'dashboard.view', 'report.view', 'sales.performance.view', 'customer.view', 'customer.manage', 'quotation.view', 'quotation.create', 'quotation.update', 'quotation.approve', 'order.view', 'order.create', 'order.update', 'order.cancel', 'inventory.view', 'warehouse.reserve', 'warehouse.outbound'))
   OR (r."code" = 'CONTENT_STAFF' AND p."code" IN ('admin.access', 'product.view', 'product.create', 'product.update', 'category.manage', 'brand.manage', 'media.manage', 'model.manage', 'content.manage', 'inventory.view'))
   OR (r."code" = 'CONTENT_MANAGER' AND p."code" IN ('admin.access', 'product.view', 'product.create', 'product.update', 'product.delete', 'product.publish', 'category.manage', 'brand.manage', 'media.manage', 'model.manage', 'content.manage', 'content.publish', 'inventory.view'))
   OR (r."code" = 'WAREHOUSE_STAFF' AND p."code" IN ('admin.access', 'order.view', 'order.update', 'inventory.view', 'inventory.update', 'warehouse.reserve', 'warehouse.outbound'))
   OR (r."code" = 'ACCOUNTANT' AND p."code" IN ('admin.access', 'order.view', 'payment.view', 'payment.update', 'report.view'))
   OR (r."code" = 'MANAGER' AND p."code" IN ('admin.access', 'dashboard.view', 'report.view', 'sales.performance.view', 'customer.view', 'quotation.view', 'order.view', 'product.view', 'inventory.view', 'payment.view'))
   OR (r."code" = 'IT_ADMIN' AND p."code" IN ('admin.access', 'user.manage', 'role.manage', 'permission.manage', 'audit.view', 'integration.view', 'integration.retry', 'settings.manage'))
ON CONFLICT DO NOTHING;

ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permissionId_fkey" FOREIGN KEY ("permissionId") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
