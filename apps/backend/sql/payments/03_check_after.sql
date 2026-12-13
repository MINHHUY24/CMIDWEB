-- Read only. All checks should return true. No provider is enabled by this SQL.
SELECT EXISTS (
  SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
  JOIN pg_namespace n ON n.oid = t.typnamespace
  WHERE n.nspname = 'public' AND t.typname = 'PaymentProvider' AND e.enumlabel = 'SEPAY'
) AS sepay_enum_ok;

SELECT EXISTS (
  SELECT 1 FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'site_settings'
    AND column_name = 'payment_config' AND data_type = 'jsonb'
    AND is_nullable = 'YES' AND column_default IS NULL
) AS nullable_configuration_ok;

SELECT (SELECT count(*) FROM orders) AS orders,
       (SELECT count(*) FROM payment_transactions) AS payment_transactions,
       (SELECT count(*) FROM casso_webhook_events) AS casso_events;

SELECT migration_name, finished_at, rolled_back_at
FROM _prisma_migrations
WHERE migration_name = '20261212150000_payment_provider_settings';
