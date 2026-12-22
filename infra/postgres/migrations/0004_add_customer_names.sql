-- Evidence shows a customer's name beside its ID. The name is the current one.
CREATE OR REPLACE VIEW analytics.subscription_month AS
SELECT
  snapshot.customer_id,
  snapshot.subscription_id,
  snapshot.month,
  snapshot.mrr_eur_cents,
  snapshot.mrr_eur_cents > 0 AS is_active_at_month_end,
  snapshot.plan,
  snapshot.country,
  snapshot.region,
  snapshot.industry,
  snapshot.company_size,
  snapshot.cancelled_at,
  customer.customer_name
FROM staging.subscription_month_snapshots AS snapshot
JOIN staging.customers AS customer USING (customer_id);
