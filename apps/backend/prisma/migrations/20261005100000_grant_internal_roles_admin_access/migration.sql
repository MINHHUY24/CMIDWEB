-- All internal roles must be able to pass the admin-console entry check.
-- CUSTOMER remains a public-site role and is deliberately excluded.
INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT role_record."id", permission_record."id"
FROM "roles" AS role_record
CROSS JOIN "permissions" AS permission_record
WHERE role_record."code" <> 'CUSTOMER'
  AND permission_record."code" = 'admin.access'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
