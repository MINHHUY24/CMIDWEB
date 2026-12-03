ALTER TABLE "contact_inquiries" ADD COLUMN "assigned_to_id" INTEGER;

ALTER TABLE "contact_inquiries"
  ADD CONSTRAINT "contact_inquiries_assigned_to_id_fkey"
  FOREIGN KEY ("assigned_to_id") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "contact_inquiries_assigned_to_id_status_idx"
  ON "contact_inquiries"("assigned_to_id", "status");

INSERT INTO "permissions" ("id", "code", "name", "group_name", "updatedAt")
VALUES ('perm_inquiry_assign', 'inquiry.assign', 'Phân công yêu cầu liên hệ', 'Kinh doanh', CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id" FROM "roles" r CROSS JOIN "permissions" p
WHERE r."code" = 'SALES_MANAGER' AND p."code" = 'inquiry.assign'
ON CONFLICT DO NOTHING;
