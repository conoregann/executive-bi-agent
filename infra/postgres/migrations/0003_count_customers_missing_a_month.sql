-- A customer without a row in one of the two months has no MRR in it. The view
-- used to leave such customers out, so new customers were missing from movement.
CREATE OR REPLACE VIEW analytics.customer_mrr_movement_monthly AS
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
  month,
  customer_id,
  COALESCE(current_month.plan, previous_month.plan) AS plan,
  COALESCE(current_month.country, previous_month.country) AS country,
  COALESCE(current_month.region, previous_month.region) AS region,
  COALESCE(current_month.industry, previous_month.industry) AS industry,
  COALESCE(current_month.company_size, previous_month.company_size) AS company_size,
  COALESCE(previous_month.customer_mrr_eur_cents, 0) AS prior_mrr_eur_cents,
  COALESCE(current_month.customer_mrr_eur_cents, 0) AS current_mrr_eur_cents,
  CASE
    WHEN COALESCE(previous_month.customer_mrr_eur_cents, 0) = COALESCE(current_month.customer_mrr_eur_cents, 0) THEN 'none'
    WHEN COALESCE(previous_month.customer_mrr_eur_cents, 0) = 0 THEN 'new'
    WHEN COALESCE(current_month.customer_mrr_eur_cents, 0) = 0 THEN 'churn'
    WHEN current_month.customer_mrr_eur_cents > previous_month.customer_mrr_eur_cents THEN 'expansion'
    ELSE 'contraction'
  END AS movement_type
FROM customer_month AS current_month
FULL JOIN (
  SELECT (month + INTERVAL '1 month')::DATE AS month, customer_id, plan, country, region, industry, company_size, customer_mrr_eur_cents
  FROM customer_month
) AS previous_month USING (month, customer_id)
-- Only months that have a month before them can be compared.
WHERE month IN (SELECT month FROM customer_month)
  AND month > (SELECT MIN(month) FROM customer_month);
