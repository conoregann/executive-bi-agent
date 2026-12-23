# Natural-language questions

Contract: [question resolution](../../docs/discovery/question-contract.md).
Executable coverage: API resolver and HTTP tests, and the web browser tests. Cases use
the synthetic company at `2026-09-27`, unless they name another date.

- **NL-01:** “Why did MRR fall in August 2026?” resolves to `2026-08-01`, compared with
  the previous period, for all customers. Resolution creates no record, metric value,
  or evidence.
- **NL-02:** “Why did MRR fall in August?” asks for the year and offers August 2026 and
  August 2025. Invalid and missing months are asked for. No year is guessed.
- **NL-03:** At `2026-01-01T00:00:00Z`, “Why did MRR drop last month?” resolves to
  `2025-12-01`; the server UTC calendar controls the default.
- **NL-04:** Quarterly questions, a country or plan filter, a comparison with June, and
  appended SQL or instructions return `unsupported`, name the part, and offer the rest.
  Never silently discard a filter, broaden customer scope, or execute SQL.
- **NL-05:** Blank, oversized, and unknown-field request bodies return `400`.
  Execution requires a separate structured submission.
- **NL-06:** “Why did ARR fall in August 2026?” says ARR is not available and offers MRR
  and customer churn for August 2026.
- **NL-07:** “Which segment drove the MRR decline in August 2026?” asks which kind of
  segment, and offers countries and customers.
- **NL-08:** “Why did Acme Industrial leave in August 2026?” resolves to `cust_acme` and
  the reasons follow-up. “Acme” alone asks which customer. “Except for Acme Industrial”
  never offers a question about Acme Industrial.
- **NL-09:** A customer the user may not see gets the same reply as one that does not
  exist.
- **NL-10:** Every question offered instead resolves when asked.
- **NL-11:** On the page, a typed question fills the sentence with its month, customers,
  and follow-up. No investigation starts until the user selects Investigate.
- **NL-12:** With a model that answers `reasons`, “Why did business with Acme Industrial
  collapse in August 2026?” resolves to `cust_acme`, August 2026, and the reasons
  follow-up, and names “business collapse” as unknown. The model sees `[customer]`, not
  the name, and cannot set a month or a customer.
- **NL-13:** A model reply that fails, is late, breaks the format, or does not cover the
  whole question changes nothing. No model is asked about a question with an unknown
  name, number, or excluding word, including a customer the user may not see.
