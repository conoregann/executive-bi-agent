-- Synthetic data only. Repeating it keeps existing rows.
INSERT INTO raw.source_snapshots (source, freshness) VALUES
  ('analytics.subscription_month', '2026-09-01T08:00:00Z')
ON CONFLICT (source) DO NOTHING;

INSERT INTO raw.subscription_month_coverage (month, status, freshness) VALUES
  ('2026-06-01', 'complete', '2026-09-01T08:00:00Z'),
  ('2026-07-01', 'complete', '2026-09-01T08:00:00Z'),
  ('2026-08-01', 'complete', '2026-09-01T08:00:00Z')
ON CONFLICT (month) DO NOTHING;

INSERT INTO raw.customers (customer_id, customer_name, industry, country, company_size, plan, acquisition_channel, account_owner, created_at) VALUES
  ('cust_acme', 'Acme Industrial', 'manufacturing', 'DE', 'enterprise', 'enterprise', 'sales_outbound', 'Marta Fischer', '2025-02-10T09:00:00Z'),
  ('cust_berlin', 'Berlin Legal', 'professional_services', 'DE', 'mid_market', 'growth', 'partner', 'Jonas Weber', '2025-04-18T09:00:00Z'),
  ('cust_london', 'London Retail Group', 'retail', 'GB', 'enterprise', 'enterprise', 'sales_outbound', 'Amelia Smith', '2025-01-12T09:00:00Z'),
  ('cust_nordic', 'Nordic Ventures', 'technology', 'SE', 'small', 'starter', 'product_led', 'Lina Berg', '2026-05-05T09:00:00Z'),
  ('cust_riviera', 'Riviera Advisory', 'financial_services', 'FR', 'mid_market', 'growth', 'paid_search', 'Claire Martin', '2025-06-02T09:00:00Z')
ON CONFLICT (customer_id) DO NOTHING;

-- Synthetic period-start reporting dimensions; Berlin transfers and upgrades in July.
INSERT INTO raw.customer_month_dimensions (customer_id, month, plan, country, industry, company_size) VALUES
  ('cust_acme', '2026-06-01', 'enterprise', 'DE', 'manufacturing', 'enterprise'),
  ('cust_berlin', '2026-06-01', 'starter', 'GB', 'professional_services', 'mid_market'),
  ('cust_london', '2026-06-01', 'enterprise', 'GB', 'retail', 'enterprise'),
  ('cust_nordic', '2026-06-01', 'starter', 'SE', 'technology', 'small'),
  ('cust_riviera', '2026-06-01', 'growth', 'FR', 'financial_services', 'mid_market'),
  ('cust_acme', '2026-07-01', 'enterprise', 'DE', 'manufacturing', 'enterprise'),
  ('cust_berlin', '2026-07-01', 'growth', 'DE', 'professional_services', 'mid_market'),
  ('cust_london', '2026-07-01', 'enterprise', 'GB', 'retail', 'enterprise'),
  ('cust_nordic', '2026-07-01', 'starter', 'SE', 'technology', 'small'),
  ('cust_riviera', '2026-07-01', 'growth', 'FR', 'financial_services', 'mid_market'),
  ('cust_acme', '2026-08-01', 'enterprise', 'DE', 'manufacturing', 'enterprise'),
  ('cust_berlin', '2026-08-01', 'growth', 'DE', 'professional_services', 'mid_market'),
  ('cust_london', '2026-08-01', 'enterprise', 'GB', 'retail', 'enterprise'),
  ('cust_nordic', '2026-08-01', 'starter', 'SE', 'technology', 'small'),
  ('cust_riviera', '2026-08-01', 'growth', 'FR', 'financial_services', 'mid_market')
ON CONFLICT (customer_id, month) DO NOTHING;

INSERT INTO raw.subscription_month_snapshots (customer_id, subscription_id, month, mrr_eur_cents, subscription_status, cancelled_at) VALUES
  ('cust_acme', 'sub_acme', '2026-06-01', 240000, 'active', NULL),
  ('cust_berlin', 'sub_berlin', '2026-06-01', 70000, 'active', NULL),
  ('cust_berlin', 'sub_berlin_extra', '2026-06-01', 20000, 'active', NULL),
  ('cust_london', 'sub_london', '2026-06-01', 50000, 'active', NULL),
  ('cust_nordic', 'sub_nordic', '2026-06-01', 60000, 'active', NULL),
  ('cust_riviera', 'sub_riviera', '2026-06-01', 40000, 'active', NULL),
  ('cust_acme', 'sub_acme', '2026-07-01', 240000, 'active', NULL), ('cust_berlin', 'sub_berlin', '2026-07-01', 90000, 'active', NULL),
  ('cust_london', 'sub_london', '2026-07-01', 50000, 'active', NULL), ('cust_nordic', 'sub_nordic', '2026-07-01', 0, 'cancelled', NULL),
  ('cust_riviera', 'sub_riviera', '2026-07-01', 40000, 'active', NULL), ('cust_acme', 'sub_acme', '2026-08-01', 0, 'cancelled', '2026-08-12T10:00:00Z'),
  ('cust_berlin', 'sub_berlin', '2026-08-01', 110000, 'active', NULL), ('cust_london', 'sub_london', '2026-08-01', 50000, 'active', NULL),
  ('cust_nordic', 'sub_nordic', '2026-08-01', 60000, 'active', NULL), ('cust_riviera', 'sub_riviera', '2026-08-01', 30000, 'active', NULL)
ON CONFLICT (customer_id, subscription_id, month) DO NOTHING;

INSERT INTO raw.support_tickets (ticket_id, customer_id, category, priority, status, opened_at, resolved_at, csat) VALUES
  ('ticket_281', 'cust_acme', 'payments', 'urgent', 'resolved', '2026-08-14T08:30:00Z', '2026-08-16T18:00:00Z', 2),
  ('ticket_282', 'cust_berlin', 'billing', 'normal', 'resolved', '2026-08-19T10:00:00Z', '2026-08-20T15:00:00Z', 4)
ON CONFLICT (ticket_id) DO NOTHING;

INSERT INTO raw.company_documents (document_id, document_type, department, title, occurred_on, customer_id, relative_path, confidentiality) VALUES
  ('doc_incident_281', 'incident_postmortem', 'engineering', 'Payment provider incident #281', '2026-08-16', NULL, 'data/synthetic/knowledge/2026-08-payment-incident-281.md', 'internal'),
  ('doc_sales_august', 'sales_review', 'sales', 'August sales review', '2026-08-31', 'cust_acme', 'data/synthetic/knowledge/2026-08-sales-review.md', 'internal')
ON CONFLICT (document_id) DO NOTHING;

INSERT INTO raw.operational_coverage (source, month, status, freshness)
SELECT item->>'source', (item->>'month')::date, item->>'status', (item->>'freshness')::timestamptz
FROM jsonb_array_elements((pg_read_file('/fixtures/operations-2026.json')::jsonb)->'coverage') item
ON CONFLICT (source, month) DO NOTHING;

INSERT INTO raw.operational_records (record_id, record)
SELECT item->>'recordId', item
FROM jsonb_array_elements((pg_read_file('/fixtures/operations-2026.json')::jsonb)->'rows') item
ON CONFLICT (record_id) DO UPDATE SET record = EXCLUDED.record;
