-- The schema as it stood before migrations were recorded. Databases created
-- earlier already have it, so migrate.sh records it for them without running it.
CREATE SCHEMA raw;
CREATE SCHEMA staging;
CREATE SCHEMA analytics;

CREATE TABLE raw.source_snapshots (
  source TEXT PRIMARY KEY,
  freshness TIMESTAMPTZ NOT NULL
);

CREATE TABLE raw.subscription_month_coverage (
  month DATE PRIMARY KEY CHECK (month = date_trunc('month', month)::DATE),
  status TEXT NOT NULL CHECK (status IN ('complete', 'incomplete', 'unavailable', 'stale')),
  freshness TIMESTAMPTZ NOT NULL
);

CREATE TABLE raw.customers (
  customer_id TEXT PRIMARY KEY,
  customer_name TEXT NOT NULL,
  industry TEXT NOT NULL,
  country TEXT NOT NULL CHECK (country ~ '^[A-Z]{2}$'),
  company_size TEXT NOT NULL CHECK (company_size IN ('small', 'mid_market', 'enterprise')),
  plan TEXT NOT NULL CHECK (plan IN ('starter', 'growth', 'enterprise')),
  acquisition_channel TEXT NOT NULL,
  account_owner TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE raw.subscription_month_snapshots (
  customer_id TEXT NOT NULL REFERENCES raw.customers(customer_id),
  subscription_id TEXT NOT NULL,
  month DATE NOT NULL CHECK (month = date_trunc('month', month)::DATE),
  mrr_eur_cents BIGINT NOT NULL CHECK (mrr_eur_cents >= 0),
  subscription_status TEXT NOT NULL CHECK (subscription_status IN ('active', 'cancelled')),
  cancelled_at TIMESTAMPTZ,
  PRIMARY KEY (customer_id, subscription_id, month)
);

-- Synthetic reporting dimensions are captured once per customer and period.
CREATE TABLE raw.customer_month_dimensions (
  customer_id TEXT NOT NULL REFERENCES raw.customers(customer_id),
  month DATE NOT NULL CHECK (month = date_trunc('month', month)::DATE),
  plan TEXT NOT NULL CHECK (plan IN ('starter', 'growth', 'enterprise')),
  country TEXT NOT NULL CHECK (country ~ '^[A-Z]{2}$'),
  industry TEXT NOT NULL,
  company_size TEXT NOT NULL CHECK (company_size IN ('small', 'mid_market', 'enterprise')),
  PRIMARY KEY (customer_id, month)
);

ALTER TABLE raw.subscription_month_snapshots
  ADD CONSTRAINT subscription_month_dimensions_fk
  FOREIGN KEY (customer_id, month) REFERENCES raw.customer_month_dimensions(customer_id, month);

CREATE TABLE raw.support_tickets (
  ticket_id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES raw.customers(customer_id),
  category TEXT NOT NULL,
  priority TEXT NOT NULL CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status TEXT NOT NULL CHECK (status IN ('open', 'pending', 'resolved')),
  opened_at TIMESTAMPTZ NOT NULL,
  resolved_at TIMESTAMPTZ,
  csat SMALLINT CHECK (csat BETWEEN 1 AND 5)
);

CREATE TABLE raw.company_documents (
  document_id TEXT PRIMARY KEY,
  document_type TEXT NOT NULL,
  department TEXT NOT NULL,
  title TEXT NOT NULL,
  occurred_on DATE NOT NULL,
  customer_id TEXT REFERENCES raw.customers(customer_id),
  relative_path TEXT NOT NULL UNIQUE,
  confidentiality TEXT NOT NULL CHECK (confidentiality IN ('internal', 'restricted'))
);

CREATE VIEW staging.customers AS
SELECT
  customer_id,
  customer_name,
  industry,
  country,
  CASE
    WHEN country IN ('GB', 'IE') THEN 'uk_ireland'
    WHEN country IN ('DE', 'AT', 'CH') THEN 'dach'
    WHEN country IN ('DK', 'FI', 'NO', 'SE') THEN 'nordics'
    WHEN country IN ('CA', 'US') THEN 'north_america'
    ELSE 'rest_of_europe'
  END AS region,
  company_size,
  plan,
  acquisition_channel,
  account_owner,
  created_at
FROM raw.customers;

CREATE VIEW staging.subscription_month_snapshots AS
SELECT
  snapshot.customer_id,
  snapshot.subscription_id,
  snapshot.month,
  snapshot.mrr_eur_cents,
  snapshot.subscription_status,
  dimension.plan,
  dimension.country,
  CASE
    WHEN dimension.country IN ('GB', 'IE') THEN 'uk_ireland'
    WHEN dimension.country IN ('DE', 'AT', 'CH') THEN 'dach'
    WHEN dimension.country IN ('DK', 'FI', 'NO', 'SE') THEN 'nordics'
    WHEN dimension.country IN ('CA', 'US') THEN 'north_america'
    ELSE 'rest_of_europe'
  END AS region,
  dimension.industry,
  dimension.company_size,
  snapshot.cancelled_at
FROM raw.subscription_month_snapshots AS snapshot
JOIN raw.customer_month_dimensions AS dimension
  ON dimension.customer_id = snapshot.customer_id AND dimension.month = snapshot.month;

CREATE VIEW analytics.subscription_month AS
SELECT
  customer_id,
  subscription_id,
  month,
  mrr_eur_cents,
  mrr_eur_cents > 0 AS is_active_at_month_end,
  plan,
  country,
  region,
  industry,
  company_size,
  cancelled_at
FROM staging.subscription_month_snapshots;

CREATE VIEW analytics.subscription_month_freshness AS
SELECT freshness
FROM raw.source_snapshots
WHERE source = 'analytics.subscription_month';

CREATE VIEW analytics.subscription_month_coverage AS
SELECT month, status, freshness FROM raw.subscription_month_coverage;

CREATE VIEW analytics.mrr_monthly AS
SELECT
  month,
  SUM(mrr_eur_cents) FILTER (WHERE is_active_at_month_end) AS mrr_eur_cents,
  COUNT(DISTINCT customer_id) FILTER (WHERE is_active_at_month_end) AS active_customers
FROM analytics.subscription_month
GROUP BY month;

CREATE VIEW analytics.customer_mrr_movement_monthly AS
WITH customer_month AS (
  SELECT
    month,
    customer_id,
    MAX(plan) AS plan,
    MAX(country) AS country,
    MAX(region) AS region,
    MAX(industry) AS industry,
    MAX(company_size) AS company_size,
    SUM(mrr_eur_cents) AS customer_mrr_eur_cents
  FROM analytics.subscription_month
  GROUP BY month, customer_id
)
SELECT
  current_month.month,
  current_month.customer_id,
  current_month.plan,
  current_month.country,
  current_month.region,
  current_month.industry,
  current_month.company_size,
  previous_month.customer_mrr_eur_cents AS prior_mrr_eur_cents,
  current_month.customer_mrr_eur_cents AS current_mrr_eur_cents,
  CASE
    WHEN previous_month.customer_mrr_eur_cents = 0 AND current_month.customer_mrr_eur_cents > 0 THEN 'new'
    WHEN previous_month.customer_mrr_eur_cents > 0 AND current_month.customer_mrr_eur_cents > previous_month.customer_mrr_eur_cents THEN 'expansion'
    WHEN previous_month.customer_mrr_eur_cents > 0 AND current_month.customer_mrr_eur_cents > 0 AND current_month.customer_mrr_eur_cents < previous_month.customer_mrr_eur_cents THEN 'contraction'
    WHEN previous_month.customer_mrr_eur_cents > 0 AND current_month.customer_mrr_eur_cents = 0 THEN 'churn'
    ELSE 'none'
  END AS movement_type
FROM customer_month AS current_month
JOIN customer_month AS previous_month
  ON previous_month.customer_id = current_month.customer_id
 AND previous_month.month = (current_month.month - INTERVAL '1 month')::DATE;

CREATE VIEW analytics.mrr_movement_monthly AS
SELECT
  month,
  SUM(prior_mrr_eur_cents) AS starting_mrr_eur_cents,
  SUM(current_mrr_eur_cents) AS ending_mrr_eur_cents,
  SUM(current_mrr_eur_cents) FILTER (WHERE movement_type = 'new') AS new_mrr_eur_cents,
  SUM(current_mrr_eur_cents - prior_mrr_eur_cents) FILTER (WHERE movement_type = 'expansion') AS expansion_mrr_eur_cents,
  SUM(prior_mrr_eur_cents - current_mrr_eur_cents) FILTER (WHERE movement_type = 'contraction') AS contraction_mrr_eur_cents,
  SUM(prior_mrr_eur_cents) FILTER (WHERE movement_type = 'churn') AS churned_mrr_eur_cents,
  COUNT(*) FILTER (WHERE prior_mrr_eur_cents > 0) AS starting_customers,
  COUNT(*) FILTER (WHERE movement_type = 'churn') AS churned_customers
FROM analytics.customer_mrr_movement_monthly
GROUP BY month;

CREATE SCHEMA app;

CREATE TABLE app.investigations (
    investigation_id text PRIMARY KEY CHECK (investigation_id ~ '^[A-Za-z0-9_-]{1,100}$'),
    plan jsonb NOT NULL,
    access_token_hash text NOT NULL CHECK (access_token_hash ~ '^[0-9a-f]{64}$'),
    record jsonb,
    evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    finalized_at timestamptz,
    CONSTRAINT investigation_terminal_pair CHECK ((record IS NULL) = (finalized_at IS NULL))
);

REVOKE ALL ON SCHEMA app FROM PUBLIC;
REVOKE ALL ON app.investigations FROM PUBLIC;

-- Dedicated reader for the local synthetic analytics dataset only.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'executive_bi_analytics') THEN
    CREATE ROLE executive_bi_analytics LOGIN PASSWORD 'synthetic_analytics_local_only';
  END IF;
END
$$;
ALTER ROLE executive_bi_analytics SET default_transaction_read_only = on;
ALTER ROLE executive_bi_analytics SET statement_timeout = '5s';
GRANT USAGE ON SCHEMA analytics TO executive_bi_analytics;
GRANT SELECT ON analytics.subscription_month, analytics.subscription_month_freshness, analytics.subscription_month_coverage TO executive_bi_analytics;

-- Synthetic source-shaped operational records; fixed analytics reader only.
CREATE TABLE raw.operational_coverage (
 source text NOT NULL CHECK (source IN ('crm','support','usage')),
 month date NOT NULL CHECK (month = date_trunc('month', month)::date),
 status text NOT NULL CHECK (status IN ('complete','incomplete','unavailable','stale')),
 freshness timestamptz NOT NULL,
 PRIMARY KEY (source, month)
);
CREATE VIEW analytics.operational_coverage AS
SELECT source, month, status, freshness FROM raw.operational_coverage;
GRANT SELECT ON analytics.operational_coverage TO executive_bi_analytics;
CREATE TABLE raw.operational_records (
 record_id text PRIMARY KEY,
 record jsonb NOT NULL CHECK (record->>'source' IN ('crm','support','usage')),
 label text NOT NULL DEFAULT 'synthetic' CHECK (label = 'synthetic')
);
CREATE VIEW staging.operational_records AS
SELECT record_id, record->>'customerId' AS customer_id, record->>'source' AS source,
 (record->>'month')::date AS month, record
FROM raw.operational_records;
CREATE VIEW analytics.operational_records AS
SELECT record_id, customer_id, source, month, record FROM staging.operational_records;
GRANT SELECT ON analytics.operational_records TO executive_bi_analytics;

-- One-company local identities. Credentials and grants are provisioned by an operator.
CREATE TABLE app.users (
  user_id text PRIMARY KEY CHECK (user_id ~ '^[A-Za-z0-9_-]{1,100}$'),
  username text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin', 'restricted')),
  active boolean NOT NULL DEFAULT true
);
CREATE TABLE app.user_customer_scopes (
  user_id text NOT NULL REFERENCES app.users(user_id) ON DELETE CASCADE,
  customer_id text NOT NULL,
  PRIMARY KEY (user_id, customer_id)
);
CREATE TABLE app.sessions (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  user_id text NOT NULL REFERENCES app.users(user_id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE TABLE app.investigation_owners (
  investigation_id text PRIMARY KEY REFERENCES app.investigations(investigation_id),
  user_id text NOT NULL REFERENCES app.users(user_id)
);
REVOKE ALL ON app.users, app.user_customer_scopes, app.sessions, app.investigation_owners FROM PUBLIC;
