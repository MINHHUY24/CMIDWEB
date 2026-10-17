-- Ticket codes identify the department that created the request.  Retain the
-- existing globally unique number so links and ordering stay stable.
--
-- Prefix legend:
-- AD = quản trị, IT = kỹ thuật, KD = kinh doanh, MKT = content/marketing,
-- KHO = kho, TC = tài chính/kế toán, QL = quản lý, KH = khách hàng,
-- NB = nội bộ chưa phân loại.

-- Use a temporary unique value first so an existing custom prefix can never
-- collide while the rows are being renamed.
UPDATE "helpdesk_tickets"
SET "code" = '__legacy_helpdesk_code__' || "id";

UPDATE "helpdesk_tickets" AS ticket
SET "code" = CASE
  WHEN user_record."role" = 'SUPER_ADMIN' THEN 'AD'
  WHEN user_record."role" = 'IT_ADMIN' THEN 'IT'
  WHEN user_record."role" IN ('SALES_STAFF', 'SALES_MANAGER') THEN 'KD'
  WHEN user_record."role" IN ('CONTENT_STAFF', 'CONTENT_MANAGER') THEN 'MKT'
  WHEN user_record."role" = 'WAREHOUSE_STAFF' THEN 'KHO'
  WHEN user_record."role" = 'ACCOUNTANT' THEN 'TC'
  WHEN user_record."role" = 'MANAGER' THEN 'QL'
  WHEN user_record."role" = 'CUSTOMER' THEN 'KH'
  ELSE 'NB'
END || '-' || LPAD(ticket."number"::text, 5, '0')
FROM "users" AS user_record
WHERE user_record."id" = ticket."requesterId";

-- A ticket whose former requester no longer exists remains readable and
-- explicitly marked as an unclassified internal request.
UPDATE "helpdesk_tickets"
SET "code" = 'NB-' || LPAD("number"::text, 5, '0')
WHERE LEFT("code", 24) = '__legacy_helpdesk_code__';
