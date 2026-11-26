CREATE TYPE "HelpdeskTicketStatus" AS ENUM (
  'OPEN',
  'IN_PROGRESS',
  'WAITING_FOR_EMPLOYEE',
  'RESOLVED',
  'CLOSED'
);

CREATE TYPE "HelpdeskTicketPriority" AS ENUM (
  'LOW',
  'NORMAL',
  'HIGH',
  'URGENT'
);

CREATE TYPE "HelpdeskTicketCategory" AS ENUM (
  'ACCOUNT',
  'ACCESS',
  'DEVICE',
  'SOFTWARE',
  'NETWORK',
  'OTHER'
);

CREATE TABLE "helpdesk_tickets" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "category" "HelpdeskTicketCategory" NOT NULL DEFAULT 'OTHER',
  "priority" "HelpdeskTicketPriority" NOT NULL DEFAULT 'NORMAL',
  "status" "HelpdeskTicketStatus" NOT NULL DEFAULT 'OPEN',
  "requesterId" INTEGER,
  "requesterName" TEXT NOT NULL,
  "requesterEmail" TEXT NOT NULL,
  "assigneeId" INTEGER,
  "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "helpdesk_tickets_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "helpdesk_messages" (
  "id" TEXT NOT NULL,
  "ticketId" TEXT NOT NULL,
  "senderId" INTEGER,
  "senderName" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "helpdesk_messages_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "helpdesk_tickets_code_key" ON "helpdesk_tickets"("code");
CREATE INDEX "helpdesk_tickets_requesterId_updatedAt_idx" ON "helpdesk_tickets"("requesterId", "updatedAt");
CREATE INDEX "helpdesk_tickets_assigneeId_status_updatedAt_idx" ON "helpdesk_tickets"("assigneeId", "status", "updatedAt");
CREATE INDEX "helpdesk_tickets_status_lastMessageAt_idx" ON "helpdesk_tickets"("status", "lastMessageAt");
CREATE INDEX "helpdesk_messages_ticketId_createdAt_idx" ON "helpdesk_messages"("ticketId", "createdAt");
CREATE INDEX "helpdesk_messages_senderId_idx" ON "helpdesk_messages"("senderId");

ALTER TABLE "helpdesk_tickets"
  ADD CONSTRAINT "helpdesk_tickets_requesterId_fkey"
  FOREIGN KEY ("requesterId") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "helpdesk_tickets"
  ADD CONSTRAINT "helpdesk_tickets_assigneeId_fkey"
  FOREIGN KEY ("assigneeId") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "helpdesk_messages"
  ADD CONSTRAINT "helpdesk_messages_ticketId_fkey"
  FOREIGN KEY ("ticketId") REFERENCES "helpdesk_tickets"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "helpdesk_messages"
  ADD CONSTRAINT "helpdesk_messages_senderId_fkey"
  FOREIGN KEY ("senderId") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO "permissions" ("id", "code", "name", "group_name", "updatedAt") VALUES
  ('perm_helpdesk_access', 'helpdesk.access', 'Truy cập Hỗ trợ IT', 'Hệ thống', CURRENT_TIMESTAMP),
  ('perm_helpdesk_manage', 'helpdesk.manage', 'Quản lý Hỗ trợ IT', 'Hệ thống', CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO UPDATE
SET "name" = EXCLUDED."name", "group_name" = EXCLUDED."group_name", "updatedAt" = CURRENT_TIMESTAMP;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT role_record."id", permission_record."id"
FROM "roles" AS role_record
CROSS JOIN "permissions" AS permission_record
WHERE role_record."code" <> 'CUSTOMER'
  AND permission_record."code" = 'helpdesk.access'
ON CONFLICT DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT role_record."id", permission_record."id"
FROM "roles" AS role_record
CROSS JOIN "permissions" AS permission_record
WHERE role_record."code" = 'IT_ADMIN'
  AND permission_record."code" = 'helpdesk.manage'
ON CONFLICT DO NOTHING;
