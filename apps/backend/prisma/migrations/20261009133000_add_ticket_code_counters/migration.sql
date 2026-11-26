-- Keep the public, human-readable ticket code sequence per requesting
-- department. The existing `number` field remains the globally unique,
-- immutable ordering key.
CREATE TABLE "helpdesk_ticket_code_counters" (
  "prefix" TEXT NOT NULL,
  "currentNumber" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "helpdesk_ticket_code_counters_pkey" PRIMARY KEY ("prefix")
);

-- Move current codes to temporary unique values first. This makes the
-- re-numbering safe even when two existing codes exchange positions.
UPDATE "helpdesk_tickets"
SET "code" = '__helpdesk_ticket_recode__' || SPLIT_PART("code", '-', 1) || '__' || "id"
WHERE "code" ~ '^[A-Z]+-[0-9]+$';

-- Re-number the existing tickets from 1 within each department, preserving
-- their original global ticket order.
WITH numbered_tickets AS (
  SELECT
    "id",
    SUBSTRING("code" FROM '^__helpdesk_ticket_recode__([A-Z]+)__') AS "prefix",
    ROW_NUMBER() OVER (
      PARTITION BY SUBSTRING("code" FROM '^__helpdesk_ticket_recode__([A-Z]+)__')
      ORDER BY "number" ASC, "id" ASC
    )::INTEGER AS "codeNumber"
  FROM "helpdesk_tickets"
  WHERE "code" ~ '^__helpdesk_ticket_recode__[A-Z]+__'
)
UPDATE "helpdesk_tickets" AS ticket
SET "code" = numbered_tickets."prefix" || '-' || LPAD(numbered_tickets."codeNumber"::TEXT, 5, '0')
FROM numbered_tickets
WHERE ticket."id" = numbered_tickets."id";

-- Seed every department counter from its re-numbered tickets, so the next
-- ticket continues from the displayed code instead of the global sequence.
INSERT INTO "helpdesk_ticket_code_counters" ("prefix", "currentNumber", "updatedAt")
SELECT
  SPLIT_PART("code", '-', 1) AS "prefix",
  MAX(SUBSTRING("code" FROM '-([0-9]+)$')::INTEGER) AS "currentNumber",
  CURRENT_TIMESTAMP
FROM "helpdesk_tickets"
WHERE "code" ~ '^[A-Z]+-[0-9]+$'
GROUP BY SPLIT_PART("code", '-', 1);
