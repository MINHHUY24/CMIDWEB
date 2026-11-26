-- SALES_STAFF is an internal role and must be able to enter the admin console.
-- Existing databases created before the RBAC seed was completed may be missing
-- this relation even though the role is active.
INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" AS r
CROSS JOIN "permissions" AS p
WHERE r."code" = 'SALES_STAFF'
  AND p."code" = 'admin.access'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
