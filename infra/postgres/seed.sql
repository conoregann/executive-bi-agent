-- Synthetic data only. Replaces the whole company in raw with the generated one.
-- Users and investigations in app are never touched.
DELETE FROM raw.operational_records;
DELETE FROM raw.operational_coverage;
DELETE FROM raw.company_documents;
DELETE FROM raw.support_tickets;
DELETE FROM raw.subscription_month_snapshots;
DELETE FROM raw.customer_month_dimensions;
DELETE FROM raw.customers;
DELETE FROM raw.subscription_month_coverage;
DELETE FROM raw.source_snapshots;

-- Read by psql, because a hosted database server cannot open this file.
\set company `cat /fixtures/company.json`
CREATE TEMPORARY TABLE company ON COMMIT DROP AS
SELECT :'company'::jsonb AS data;

INSERT INTO raw.source_snapshots (source, freshness)
SELECT data->>'source', (data->>'freshness')::timestamptz FROM company;

INSERT INTO raw.subscription_month_coverage (month, status, freshness)
SELECT item.month, item.status, item.freshness
FROM company, jsonb_to_recordset(data->'coverage')
  AS item(month date, status text, freshness timestamptz);

INSERT INTO raw.customers (customer_id, customer_name, industry, country, company_size, plan, acquisition_channel, account_owner, created_at)
SELECT "customerId", "customerName", industry, country, "companySize", plan, "acquisitionChannel", "accountOwner", "createdAt"
FROM company, jsonb_to_recordset(data->'customers')
  AS item("customerId" text, "customerName" text, industry text, country text, "companySize" text, plan text, "acquisitionChannel" text, "accountOwner" text, "createdAt" timestamptz);

INSERT INTO raw.customer_month_dimensions (customer_id, month, plan, country, industry, company_size)
SELECT DISTINCT "customerId", month, plan, country, industry, "companySize"
FROM company, jsonb_to_recordset(data->'rows')
  AS item("customerId" text, month date, plan text, country text, industry text, "companySize" text);

INSERT INTO raw.subscription_month_snapshots (customer_id, subscription_id, month, mrr_eur_cents, subscription_status, cancelled_at)
SELECT "customerId", "subscriptionId", month, "mrrEurCents", CASE WHEN "isActiveAtMonthEnd" THEN 'active' ELSE 'cancelled' END, "cancelledAt"
FROM company, jsonb_to_recordset(data->'rows')
  AS item("customerId" text, "subscriptionId" text, month date, "mrrEurCents" bigint, "isActiveAtMonthEnd" boolean, "cancelledAt" timestamptz);

INSERT INTO raw.operational_coverage (source, month, status, freshness)
SELECT item.source, item.month, item.status, item.freshness
FROM company, jsonb_to_recordset(data->'operations'->'coverage')
  AS item(source text, month date, status text, freshness timestamptz);

INSERT INTO raw.operational_records (record_id, record)
SELECT item->>'recordId', item
FROM company, jsonb_array_elements(data->'operations'->'rows') AS item;

INSERT INTO raw.support_tickets (ticket_id, customer_id, category, priority, status, opened_at, resolved_at, csat) VALUES
  ('ticket_281', 'cust_acme', 'payments', 'urgent', 'resolved', '2026-08-14T08:30:00Z', '2026-08-16T18:00:00Z', 2),
  ('ticket_282', 'cust_berlin', 'billing', 'normal', 'resolved', '2026-08-19T10:00:00Z', '2026-08-20T15:00:00Z', 4);

INSERT INTO raw.company_documents (document_id, document_type, department, title, occurred_on, customer_id, relative_path, confidentiality) VALUES
  ('doc_incident_281', 'incident_postmortem', 'engineering', 'Payment provider incident #281', '2026-08-16', NULL, 'data/synthetic/knowledge/2026-08-payment-incident-281.md', 'internal'),
  ('doc_sales_august', 'sales_review', 'sales', 'August sales review', '2026-08-31', 'cust_acme', 'data/synthetic/knowledge/2026-08-sales-review.md', 'internal');
