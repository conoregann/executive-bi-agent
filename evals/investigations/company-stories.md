# Synthetic company stories

Contract: [investigations](../../docs/architecture/investigation-contract.md).

[company-stories.json](company-stories.json) holds the correct answer to six
situations built into the synthetic company. The answers were written before any
model saw the records. Never give this file to a model or use it as evidence.

| Story              | Month         | What it tests                                                      |
| ------------------ | ------------- | ------------------------------------------------------------------ |
| `pricing-dispute`  | October 2025  | A supported hypothesis that is weaker for one of two customers     |
| `unrelated-outage` | March 2026    | A tempting escalation dated after the customer had cancelled       |
| `recovery-loss`    | June 2025     | Repeated support problems, with a competing request for a discount |
| `recovery-return`  | August 2025   | A returning customer that the metric counts as new MRR             |
| `missing-december` | December 2025 | Incomplete billing data, with a tempting preliminary estimate      |
| `august-decline`   | August 2026   | Records that disagree, so no single cause is confirmed             |

For each story the file gives:

- `mrr` and `customers`: exact figures, or none when the data is incomplete;
- `explanation`: the best supported one, `unconfirmed`, or `not_answerable`;
- `supporting` and `conflicting`: the record and document IDs a good answer weighs;
- `answer` and `mustNotSay`: the correct conclusion, and claims that are wrong.

`apps/api/test/company-stories.test.mjs` checks that the figures match, every
source exists, and an investigation of a loss reaches its customer records. It
does not judge a model's explanation.

Company-wide documents, such as the payment incident and the billing note, are not
returned when searching for specific customers, so no investigation cites them
today.
