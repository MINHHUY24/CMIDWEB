CREATE TABLE "helpdesk_notifications" (
    "id" TEXT NOT NULL,
    "recipient_id" INTEGER NOT NULL,
    "ticket_id" TEXT NOT NULL,
    "message_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "helpdesk_notifications_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "helpdesk_notifications_message_id_key"
ON "helpdesk_notifications"("message_id");

CREATE INDEX "helpdesk_notifications_recipient_id_read_at_created_at_idx"
ON "helpdesk_notifications"("recipient_id", "read_at", "created_at");

CREATE INDEX "helpdesk_notifications_ticket_id_idx"
ON "helpdesk_notifications"("ticket_id");

ALTER TABLE "helpdesk_notifications"
ADD CONSTRAINT "helpdesk_notifications_recipient_id_fkey"
FOREIGN KEY ("recipient_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "helpdesk_notifications"
ADD CONSTRAINT "helpdesk_notifications_ticket_id_fkey"
FOREIGN KEY ("ticket_id") REFERENCES "helpdesk_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "helpdesk_notifications"
ADD CONSTRAINT "helpdesk_notifications_message_id_fkey"
FOREIGN KEY ("message_id") REFERENCES "helpdesk_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
