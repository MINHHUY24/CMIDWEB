ALTER TYPE "HelpdeskTicketStatus" ADD VALUE IF NOT EXISTS 'ACKNOWLEDGED';

CREATE TYPE "HelpdeskMessageType" AS ENUM ('REPLY', 'INTERNAL_NOTE');
CREATE TYPE "HelpdeskSlaStatus" AS ENUM ('NORMAL', 'WARNING', 'OVERDUE', 'ACHIEVED');

CREATE SEQUENCE "helpdesk_ticket_number_seq";

ALTER TABLE "helpdesk_tickets"
  ADD COLUMN "number" INTEGER NOT NULL DEFAULT nextval('"helpdesk_ticket_number_seq"'),
  ADD COLUMN "description" TEXT,
  ADD COLUMN "teamId" TEXT,
  ADD COLUMN "slaDeadline" TIMESTAMP(3),
  ADD COLUMN "slaStatus" "HelpdeskSlaStatus" NOT NULL DEFAULT 'NORMAL',
  ADD COLUMN "closedAt" TIMESTAMP(3);

SELECT setval(
  '"helpdesk_ticket_number_seq"',
  GREATEST((SELECT COALESCE(MAX("number"), 0) FROM "helpdesk_tickets"), 1),
  (SELECT COUNT(*) > 0 FROM "helpdesk_tickets")
);

ALTER TABLE "helpdesk_tickets"
  ADD CONSTRAINT "helpdesk_tickets_number_key" UNIQUE ("number");

ALTER TABLE "helpdesk_messages"
  ADD COLUMN "type" "HelpdeskMessageType" NOT NULL DEFAULT 'REPLY';

CREATE TABLE "helpdesk_teams" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "helpdesk_teams_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "helpdesk_tags" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "helpdesk_tags_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "helpdesk_ticket_tags" (
  "ticketId" TEXT NOT NULL,
  "tagId" TEXT NOT NULL,

  CONSTRAINT "helpdesk_ticket_tags_pkey" PRIMARY KEY ("ticketId", "tagId")
);

CREATE TABLE "helpdesk_attachments" (
  "id" TEXT NOT NULL,
  "ticketId" TEXT NOT NULL,
  "messageId" TEXT,
  "fileName" TEXT NOT NULL,
  "fileUrl" TEXT NOT NULL,
  "fileType" TEXT,
  "fileSize" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "helpdesk_attachments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "helpdesk_teams_name_key" ON "helpdesk_teams"("name");
CREATE UNIQUE INDEX "helpdesk_tags_name_key" ON "helpdesk_tags"("name");
CREATE INDEX "helpdesk_tickets_teamId_status_updatedAt_idx" ON "helpdesk_tickets"("teamId", "status", "updatedAt");
CREATE INDEX "helpdesk_tickets_slaDeadline_idx" ON "helpdesk_tickets"("slaDeadline");
CREATE INDEX "helpdesk_ticket_tags_tagId_idx" ON "helpdesk_ticket_tags"("tagId");
CREATE INDEX "helpdesk_attachments_ticketId_createdAt_idx" ON "helpdesk_attachments"("ticketId", "createdAt");
CREATE INDEX "helpdesk_attachments_messageId_idx" ON "helpdesk_attachments"("messageId");

ALTER TABLE "helpdesk_tickets"
  ADD CONSTRAINT "helpdesk_tickets_teamId_fkey"
  FOREIGN KEY ("teamId") REFERENCES "helpdesk_teams"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "helpdesk_ticket_tags"
  ADD CONSTRAINT "helpdesk_ticket_tags_ticketId_fkey"
  FOREIGN KEY ("ticketId") REFERENCES "helpdesk_tickets"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "helpdesk_ticket_tags"
  ADD CONSTRAINT "helpdesk_ticket_tags_tagId_fkey"
  FOREIGN KEY ("tagId") REFERENCES "helpdesk_tags"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "helpdesk_attachments"
  ADD CONSTRAINT "helpdesk_attachments_ticketId_fkey"
  FOREIGN KEY ("ticketId") REFERENCES "helpdesk_tickets"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "helpdesk_attachments"
  ADD CONSTRAINT "helpdesk_attachments_messageId_fkey"
  FOREIGN KEY ("messageId") REFERENCES "helpdesk_messages"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "helpdesk_teams" ("id", "name", "description", "isActive", "updatedAt")
VALUES ('helpdesk-team-internal', 'IT nội bộ', 'Nhóm tiếp nhận yêu cầu hỗ trợ nội bộ.', true, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO UPDATE
SET "name" = EXCLUDED."name", "description" = EXCLUDED."description", "isActive" = true, "updatedAt" = CURRENT_TIMESTAMP;

UPDATE "helpdesk_tickets"
SET "teamId" = 'helpdesk-team-internal'
WHERE "teamId" IS NULL;

UPDATE "helpdesk_tickets"
SET "closedAt" = "resolvedAt"
WHERE "status" = 'CLOSED' AND "closedAt" IS NULL;
