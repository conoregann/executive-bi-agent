DO $$
DECLARE
  fixture JSONB;
  mismatches BIGINT;
BEGIN
  fixture := pg_read_file('/fixtures/company.json')::jsonb;
  IF fixture->>'label' NOT LIKE 'Synthetic data%' THEN
    RAISE EXCEPTION 'Subscription-month fixture must be labeled synthetic';
  END IF;

  WITH expected_rows AS (
    SELECT value AS row FROM jsonb_array_elements(fixture->'rows')
  ), actual_rows AS (
    SELECT jsonb_build_object(
      'customerId', customer_id,
      'customerName', customer_name,
      'subscriptionId', subscription_id,
      'month', month::text,
      'mrrEurCents', mrr_eur_cents,
      'isActiveAtMonthEnd', is_active_at_month_end,
      'cancelledAt', CASE WHEN cancelled_at IS NULL THEN NULL ELSE to_char(cancelled_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') END,
      'plan', plan,
      'country', country,
      'region', region,
      'industry', industry,
      'companySize', company_size
    ) AS row
    FROM analytics.subscription_month
  ), differences AS (
    (SELECT row FROM expected_rows EXCEPT SELECT row FROM actual_rows)
    UNION ALL
    (SELECT row FROM actual_rows EXCEPT SELECT row FROM expected_rows)
  )
  SELECT COUNT(*) INTO mismatches FROM differences;
  IF mismatches <> 0 THEN
    RAISE EXCEPTION 'PostgreSQL subscription-month rows differ from the JSON fixture: % differences', mismatches;
  END IF;

  IF (SELECT COUNT(*) FROM analytics.subscription_month) <> jsonb_array_length(fixture->'rows') THEN
    RAISE EXCEPTION 'PostgreSQL subscription-month row count differs from the JSON fixture';
  END IF;

  IF (SELECT to_char(freshness AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') FROM analytics.subscription_month_freshness) IS DISTINCT FROM fixture->>'freshness' THEN
    RAISE EXCEPTION 'PostgreSQL freshness differs from the JSON fixture';
  END IF;

  WITH expected AS (
    SELECT value AS row FROM jsonb_array_elements(fixture->'coverage')
  ), actual AS (
    SELECT jsonb_build_object('month', month::text, 'status', status,
      'freshness', to_char(freshness AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')) AS row
    FROM analytics.subscription_month_coverage
  ), differences AS (
    (SELECT row FROM expected EXCEPT SELECT row FROM actual)
    UNION ALL
    (SELECT row FROM actual EXCEPT SELECT row FROM expected)
  )
  SELECT COUNT(*) INTO mismatches FROM differences;
  IF mismatches <> 0 OR (SELECT COUNT(*) FROM analytics.subscription_month_coverage) <> jsonb_array_length(fixture->'coverage') THEN
    RAISE EXCEPTION 'PostgreSQL coverage differs from the JSON fixture';
  END IF;

  -- Every month's movement explains its change in MRR to the cent.
  SELECT COUNT(*) INTO mismatches
  FROM analytics.mrr_movement_monthly AS movement
  JOIN analytics.mrr_monthly AS current_month USING (month)
  JOIN analytics.mrr_monthly AS previous_month
    ON previous_month.month = (movement.month - INTERVAL '1 month')::DATE
  WHERE previous_month.mrr_eur_cents <> starting_mrr_eur_cents
    OR current_month.mrr_eur_cents <> ending_mrr_eur_cents
    OR starting_mrr_eur_cents + COALESCE(new_mrr_eur_cents, 0) + COALESCE(expansion_mrr_eur_cents, 0)
      - COALESCE(contraction_mrr_eur_cents, 0) - COALESCE(churned_mrr_eur_cents, 0) <> ending_mrr_eur_cents;
  IF mismatches <> 0 THEN
    RAISE EXCEPTION 'MRR movement did not reconcile in % months', mismatches;
  END IF;
  IF (SELECT COUNT(*) FROM analytics.mrr_movement_monthly) <> (SELECT COUNT(*) - 1 FROM analytics.mrr_monthly) THEN
    RAISE EXCEPTION 'MRR movement does not cover every month after the first';
  END IF;

  -- The five fixture customers keep the figures that tests expect.
  IF EXISTS (
    SELECT 1 FROM (VALUES (DATE '2026-06-01', 480000), (DATE '2026-07-01', 420000), (DATE '2026-08-01', 250000)) AS expected(month, mrr)
    WHERE mrr <> (
      SELECT SUM(mrr_eur_cents) FROM analytics.subscription_month AS actual_month
      WHERE actual_month.month = expected.month
        AND customer_id IN ('cust_acme', 'cust_berlin', 'cust_london', 'cust_nordic', 'cust_riviera')
    )
  ) THEN
    RAISE EXCEPTION 'The five fixture customers have unexpected MRR';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM analytics.customer_mrr_movement_monthly
    WHERE customer_id = 'cust_acme' AND month = DATE '2026-08-01'
      AND prior_mrr_eur_cents = 240000 AND current_mrr_eur_cents = 0 AND movement_type = 'churn'
  ) THEN
    RAISE EXCEPTION 'Synthetic cancellation was not classified as churn';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM analytics.customer_mrr_movement_monthly
    WHERE customer_id = 'cust_nordic' AND month = DATE '2026-05-01'
      AND prior_mrr_eur_cents = 0 AND current_mrr_eur_cents = 60000 AND movement_type = 'new'
  ) THEN
    RAISE EXCEPTION 'A customer without an earlier month was not classified as new';
  END IF;

  IF (SELECT COUNT(*) FROM analytics.subscription_month WHERE customer_id = 'cust_berlin' AND month = DATE '2026-06-01') <> 2
    OR (SELECT SUM(mrr_eur_cents) FROM analytics.subscription_month WHERE customer_id = 'cust_berlin' AND month = DATE '2026-06-01') <> 90000 THEN
    RAISE EXCEPTION 'Synthetic multi-subscription customer did not aggregate to 90000 cents';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM analytics.customer_mrr_movement_monthly
    WHERE customer_id = 'cust_berlin' AND month = DATE '2026-07-01'
      AND prior_mrr_eur_cents = 90000 AND current_mrr_eur_cents = 90000
      AND movement_type = 'none' AND plan = 'growth' AND country = 'DE'
  ) THEN
    RAISE EXCEPTION 'Synthetic plan and country transfer was misclassified as customer movement';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM analytics.customer_mrr_movement_monthly
    WHERE customer_id = 'cust_nordic' AND month = DATE '2026-08-01'
      AND prior_mrr_eur_cents = 0 AND current_mrr_eur_cents = 60000 AND movement_type = 'new'
  ) THEN
    RAISE EXCEPTION 'Synthetic reactivation did not follow zero-to-positive movement semantics';
  END IF;
END $$;

-- A current-record edit must not alter any historical reporting dimension.
BEGIN;
UPDATE raw.customers SET plan = 'enterprise', country = 'FR' WHERE customer_id = 'cust_berlin';
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM analytics.subscription_month
    WHERE customer_id = 'cust_berlin'
      AND ((month = DATE '2026-06-01' AND (plan <> 'starter' OR country <> 'GB' OR region <> 'uk_ireland'))
        OR (month IN (DATE '2026-07-01', DATE '2026-08-01') AND (plan <> 'growth' OR country <> 'DE' OR region <> 'dach')))
  ) THEN
    RAISE EXCEPTION 'Current customer edit rewrote historical reporting dimensions';
  END IF;
END $$;
ROLLBACK;

SELECT 'analytics verification passed' AS result;

DO $$
BEGIN
 IF NOT has_table_privilege('executive_bi_analytics','analytics.subscription_month_coverage','SELECT')
 OR has_table_privilege('executive_bi_analytics','raw.subscription_month_coverage','SELECT') THEN
 RAISE EXCEPTION 'Coverage reader permission boundary failed'; END IF;
END $$;

DO $$
BEGIN
 IF (SELECT count(*) FROM analytics.operational_records) <> (SELECT jsonb_array_length(pg_read_file('/fixtures/company.json')::jsonb->'operations'->'rows')) THEN
 RAISE EXCEPTION 'Synthetic operational fixture parity failed';
 END IF;
 IF EXISTS (SELECT 1 FROM raw.operational_records WHERE label <> 'synthetic') THEN RAISE EXCEPTION 'Missing synthetic label'; END IF;
END $$;

DO $$
BEGIN
 IF EXISTS (
  SELECT 1 FROM jsonb_array_elements(pg_read_file('/fixtures/company.json')::jsonb->'operations'->'rows') item
  LEFT JOIN analytics.operational_records actual ON actual.record_id = item->>'recordId'
  WHERE actual.record IS DISTINCT FROM item
 ) THEN RAISE EXCEPTION 'Synthetic operational record parity failed'; END IF;
 IF EXISTS (
  WITH expected AS (SELECT item FROM jsonb_array_elements(pg_read_file('/fixtures/company.json')::jsonb->'operations'->'coverage') item),
  actual AS (SELECT jsonb_build_object('source',source,'month',month::text,'status',status,'freshness',to_char(freshness AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')) item FROM analytics.operational_coverage)
  (SELECT item FROM expected EXCEPT SELECT item FROM actual)
  UNION ALL
  (SELECT item FROM actual EXCEPT SELECT item FROM expected)
 ) THEN RAISE EXCEPTION 'Synthetic operational coverage parity failed'; END IF;
 IF NOT has_table_privilege('executive_bi_analytics','analytics.operational_records','SELECT')
 OR NOT has_table_privilege('executive_bi_analytics','analytics.operational_coverage','SELECT')
 OR has_table_privilege('executive_bi_analytics','raw.operational_records','SELECT')
 OR has_table_privilege('executive_bi_analytics','raw.operational_coverage','SELECT') THEN
 RAISE EXCEPTION 'Operational reader permission boundary failed'; END IF;
END $$;

DO $$
BEGIN
 IF to_regclass('app.users') IS NULL
 OR to_regclass('app.user_customer_scopes') IS NULL
 OR to_regclass('app.sessions') IS NULL
 OR to_regclass('app.investigation_owners') IS NULL THEN
  RAISE EXCEPTION 'User access tables are missing';
 END IF;
 IF EXISTS (
  SELECT 1 FROM information_schema.columns
  WHERE table_schema = 'app' AND table_name = 'investigations'
  AND column_name = 'access_token_hash'
 ) THEN
  RAISE EXCEPTION 'Investigation tokens remain; run pnpm db:migrate';
 END IF;
 IF has_table_privilege('executive_bi_analytics', 'app.users', 'SELECT')
 OR has_table_privilege('executive_bi_analytics', 'app.sessions', 'SELECT') THEN
  RAISE EXCEPTION 'User access tables are exposed to PUBLIC';
 END IF;
 IF has_function_privilege('executive_bi_analytics', 'app.start_visit(text, timestamptz)', 'EXECUTE')
 OR has_function_privilege('executive_bi_analytics', 'app.delete_old_visits()', 'EXECUTE') THEN
  RAISE EXCEPTION 'Demo functions are exposed to PUBLIC';
 END IF;
END $$;

-- The API's own role reaches app only, and cannot change users or grants.
DO $$ BEGIN
 IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'executive_bi_app'
   AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls))
 OR has_schema_privilege('executive_bi_app', 'raw', 'USAGE')
 OR has_schema_privilege('executive_bi_app', 'staging', 'USAGE')
 OR has_schema_privilege('executive_bi_app', 'analytics', 'USAGE')
 OR has_schema_privilege('executive_bi_app', 'app', 'CREATE')
 OR has_table_privilege('executive_bi_app', 'app.users', 'INSERT, UPDATE, DELETE')
 OR has_table_privilege('executive_bi_app', 'app.user_customer_scopes', 'INSERT, UPDATE, DELETE')
 OR has_table_privilege('executive_bi_app', 'app.investigations', 'DELETE') THEN
  RAISE EXCEPTION 'Application role permission boundary failed';
 END IF;
END $$;
