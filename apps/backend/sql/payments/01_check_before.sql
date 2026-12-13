-- Read only. Confirm the current provider enum, optional config column and counts.
SELECT e.enumlabel AS payment_provider
FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
JOIN pg_namespace n ON n.oid = t.typnamespace
WHERE n.nspname = 'public' AND t.typname = 'PaymentProvider'
ORDER BY e.enumsortorder;

SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'site_settings'
  AND column_name = 'payment_config';

SELECT (SELECT count(*) FROM orders) AS orders,
       (SELECT count(*) FROM payment_transactions) AS payment_transactions,
       (SELECT count(*) FROM casso_webhook_events) AS casso_events;
