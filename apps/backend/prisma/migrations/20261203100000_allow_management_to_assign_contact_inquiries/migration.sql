INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id" FROM "roles" r CROSS JOIN "permissions" p
WHERE r."code" = 'MANAGER' AND p."code" = 'inquiry.assign'
ON CONFLICT DO NOTHING;
