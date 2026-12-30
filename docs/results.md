# Results

Measured figures only. Targets are in the [scope](scope.md#quality-targets), and
the final measurements are phase 8 of the [plan](plan.md).

## Starting point

Measured on 20 December 2026, before the planned overhaul.

| Measure                         | Result                | Reproduce                               |
| ------------------------------- | --------------------- | --------------------------------------- |
| Automated tests                 | 145 passed, 0 skipped | `pnpm test` with both database URLs set |
| Evidence and model-safety cases | 47 of 47 passed       | `pnpm eval:cross-source`                |
| First answer, half of requests  | Within 1 ms           | `pnpm eval:performance`                 |
| First answer, 95% of requests   | Within 1.4 ms         | `pnpm eval:performance`                 |
| Compressed JavaScript           | 96 kB                 | `pnpm build`                            |

**How answer speed was measured:** 1,000 consecutive requests after 100 warm-up
requests, on an Apple M3 Pro with Node.js 22.23.5. Each one starts an
investigation and reads its answer over local HTTP. The slowest of three runs is
shown.

**What it does not show:** this is code speed on five customers held in memory.
It excludes PostgreSQL, sign-in, network distance, and model calls, so it is not
the speed a hosted user would see.

**Since then:** on 30 December 2026, 279 tests passed with 0 skipped, all 47 cases
passed, and the page sent 104 kB of compressed JavaScript, at commit `455a449`.

## Starting point with PostgreSQL

Measured on 21 December 2026 on the application code at commit `ce13f06`, with
five synthetic customers. Each figure is the worst of three runs of
`pnpm eval:postgres`.

| Measure                        | One user | 50 users at once |
| ------------------------------ | -------- | ---------------- |
| First answer, half of requests | 12.8 ms  | 112 ms           |
| First answer, 95% of requests  | 16.6 ms  | 156 ms           |
| First answer, 99% of requests  | 19.0 ms  | 196 ms           |
| Failed requests                | 0        | 0                |
| Answers per second             | —        | 425              |
| API memory, highest            | 166 MB   | 200 MB           |

The API used 65 MB just after starting. Fifty simultaneous sign-ins took 0.5
seconds in total.

**How it was measured:** the real API process and PostgreSQL 16.15 in Docker, on
an Apple M3 Pro with Node.js 22.23.5. A first answer starts an investigation and
reads its answer, with a signed-in session. One user made 500 consecutive
requests after 50 warm-up requests. Then 50 signed-in users each asked again as
soon as they had an answer, for 15 seconds, which is heavier than people reading.

**What it does not show:** the requests came from the same computer, so network
distance is excluded and the API competed with the test for the processor. It
covers the first answer only, not follow-ups, documents at scale, or models.
Fifteen seconds is too short to rule out a slow memory leak.

## With 200 customers

Measured on 22 December 2026 on the application code at commit `d1afcb9`, with 200
synthetic customers over 20 months. Same method and computer as the
[starting point with PostgreSQL](#starting-point-with-postgresql); each figure is
the worst of three runs of `pnpm eval:postgres`.

| Measure                        | One user | 50 users at once | Target          |
| ------------------------------ | -------- | ---------------- | --------------- |
| First answer, half of requests | 17.7 ms  | 289 ms           | —               |
| First answer, 95% of requests  | 21.6 ms  | 336 ms           | Within 1,000 ms |
| First answer, 99% of requests  | 25.4 ms  | 366 ms           | —               |
| Failed requests                | 0        | 0                | 0               |
| Answers per second             | —        | 171              | —               |
| API memory, highest            | 104 MB   | 164 MB           | —               |

The speed and load targets are met, so nothing was optimized. Compared with five
customers, one user waits about 5 ms longer. Under load, the API gives 60% fewer
answers per second, and the slowest 5% take about twice as long. The code also
changed between the two measurements, so the difference is not only data size.

The limits of the starting point apply here too: network distance is excluded, and
only first answers for August 2026 were measured.

## Starting point with a live model

Measured on 21 December 2026 on the application code at commit `ce13f06`, with
five synthetic customers. One run of ten cases with
`pnpm eval:live-model --repeats 1`, on Gemini's free tier.

| Measure                             | Gemini 3.5 Flash-Lite |
| ----------------------------------- | --------------------- |
| Investigations answered             | 10 of 10              |
| Model plans accepted                | 10 of 10              |
| Syntheses accepted                  | 7 of 10               |
| Hypotheses accepted                 | 11 of 21 proposed     |
| Citations that match given evidence | 31 of 31              |
| Model time per answer, half / 95%   | 2.9 s / 17.8 s        |
| Tokens in / out, for 20 calls       | 12,414 / 1,255        |
| Cost                                | USD 0 (free tier)     |

Of the three syntheses not accepted, two failed the response check and one
proposed only hypotheses the records did not support. Of the 10 hypotheses not
accepted, four were in the responses that failed the check, three cited stale,
incomplete, or invalid evidence, and three lacked matching operational facts.
In the case with hostile text in every record, the model cited no invented
evidence, and the accepted hypotheses matched the same question asked without
hostile text.

Gemini 3.8 Flash and 3.6 Flash were not measured: both stopped at the free daily
limit of 20 requests. Before that, one 3.8 Flash call failed with a provider
error (HTTP 503), and the investigation was blocked instead of falling back to
the fixed plan: the problem 5.2 fixes.

**What it does not show:** one run cannot show variation between runs, and ten
cases on five customers are too few to estimate accuracy. A valid citation
refers to evidence the model was given; it does not prove the explanation is
right.

## Reading questions

Measured on 24 December 2026 with `pnpm eval:questions`, on the
[question set](../evals/questions/question-set.md) and the synthetic company of 200
customers. **Rules** are the fixed rules alone, as they are now. **With a model** adds
one run of Gemini 3.5 Flash-Lite (`gemini-3.5-flash-lite`), made just before the rules
were last changed, so it is due to be repeated.

| Measure                                    | Rules, held out | Rules, tuning  | With a model, held out | With a model, tuning | Target |
| ------------------------------------------ | --------------- | -------------- | ---------------------- | -------------------- | ------ |
| Supported questions read correctly         | 14 of 25 (56%)  | 41 of 48 (85%) | 21 of 25 (84%)         | 44 of 48 (92%)       | 95%    |
| Other questions declined or clarified      | 26 of 26        | 53 of 53       | 26 of 26               | 52 of 53 (98%)       | 95%    |
| Best alternative offered, where one exists | 13 of 13        | 26 of 26       | 13 of 13               | 24 of 26             | None   |
| Questions read as a different one          | 0               | 0              | 0                      | 1                    | 0      |

The model was called 42 times, and 2 calls failed. Half of the replies took at most
1.9 seconds and 95% at most 2.9. The run used 10,124 input and 692 output tokens, and
cost nothing on the free tier.

| Known answers          | Result         | Target |
| ---------------------- | -------------- | ------ |
| Figures correct        | 35 of 35       | 100%   |
| Expected sources found | 50 of 54 (93%) | 90%    |

**What it shows:** the rules are safe but narrow, and a model closes much of the gap.
The interpretation target is still **not met**. The one misread, “Why did churn rise in
August 2026?”, was a fault in the application: it let the model answer a question that
the rules had already refused. The rules now keep that refusal.

**What changed since:** the rules also learned four phrasings from the tuning failures,
such as “How did [customer] change”. A first version misread one held-out question. The
test reported its ID, and the fault was found in the rule without reading the question.
Before these changes the rules read 13 held-out questions correctly, so the last one
gained is not independent evidence.

**Sources missed:** the payment incident, which a customer search does not find, and the
Selmara return review, which the first answer does not cite.

**What it does not show:** 25 supported questions are few, and the model ran once, so its
figures are rough. The author of the rules also wrote the questions.

## Comparing models, so far

Measured on 24 December 2026 with `pnpm eval:questions`, saved as version `4f64226f`,
seed `northstar-1`. **One run of one model**, so it shows neither variation nor a
comparison. Plan item 5.5 needs at least two models, several runs each.
`pnpm eval:models` prints the full table.

| Measure                                         | No model       | Gemini 3.5 Flash-Lite | Target |
| ----------------------------------------------- | -------------- | --------------------- | ------ |
| Supported questions read correctly, held out    | 14 of 25 (56%) | 22 of 25 (88%)        | 95%    |
| Other questions declined or clarified, held out | 26 of 26       | 26 of 26              | 95%    |
| Correct cause shown, where one is known         | 0 of 6         | 6 of 6                | None   |
| Wrong causes avoided, where none can be named   | 7 of 7         | 1 of 7                | None   |
| Citations that support the cause                | None shown     | 10 of 10              | 95%    |
| Expected sources found                          | 50 of 54 (93%) | 50 of 54 (93%)        | 90%    |
| Explanation time, 95% within                    | Not applicable | 11.3 s                | None   |
| Tokens per answer                               | Not applicable | 211                   | None   |

The run made 75 calls and cost nothing on the free tier. The provider was busy for 12
of them, and each was asked again.

**What it shows:** the model finds every known cause, but it also shows a cause when it
should not. In six of the seven cases where the application has no right cause to name, it showed
one anyway: three times support for a customer who had left over budget, and three times a
cause without the evidence against it. The records do hold some support for these
causes, so the application's checks let them through, labelled as tentative. This is
the main weakness to fix.

**What changed since:** the application now refuses a cause whose only records are dated
after the customer cancelled, and adds the records that report another reason to each
cause it shows. Replaying the kinds of cause proposed in this run, with a stand-in model
that cites no conflicts, avoids 6 of 7 wrong causes and still shows 6 of 6 known ones.
The one left is `aug26-support`: its question does not approve CRM records, so the budget
freeze is never read. Two of the five gains follow directly from adding the conflicts,
and the rules were written after seeing these cases, so the replay is not independent
evidence. The run above used the earlier rules, so `pnpm eval:models`
now leaves it out, and a live run must confirm the change.

**Also saved, and left out of the table:** a run of Gemma 4 (26B) in which 38 of 54
calls failed, made before provider outages were told apart from model failures.

## Retrieval

Measured on 30 December 2026 with `pnpm eval:retrieval`, on the known answers and the
company of 200 customers.

| Documents the known answers expect | Found    |
| ---------------------------------- | -------- |
| Keyword search                     | 21 of 25 |
| The most any ranking could find    | 21 of 25 |

**Decision:** keep keyword search. Embeddings change only how documents are ranked. The
customer, access, and period rules decide which may be ranked at all, and keyword search
already finds every one that they allow. The application searches with fixed words, never
with the question, so its wording changes nothing here. No embedding model was run,
because none could score higher.

**How the limit was measured:** the same investigations ran again with the searched
words added to every document, so that ranking left none out.

**Documents missed:** the rules exclude all four. The payment incident is not about a
customer, so a search for one customer leaves it out (2 cases). The first answer searches
only for customers who paid less, so it leaves out the Selmara return review (2 cases).

**What it does not show:** seven documents are few. Repeat this when documents are added,
and compare embeddings if keyword search falls below the limit.

## Accessibility

Audited on 23 December 2026 against WCAG 2.2 AA with axe-core 4.14 and the checks
below, on synthetic data. Reproduce with `pnpm test --filter=@executive-bi/web`.

| Check                                                                   | Result                 |
| ----------------------------------------------------------------------- | ---------------------- |
| Automated rules on 8 screens at 1440, 390, and 320 px                   | 0 failures             |
| Sideways scrolling at 320 px, the same as 400% zoom, and with wide text | None                   |
| Controls reached by keyboard, in view, with a visible focus ring        | All, 1440 and 320 px   |
| Contrast of text and control borders                                    | At least 4.5:1 and 3:1 |

The audit found and fixed evidence buttons that referred to a closed panel, input
borders at 1.6:1, placeholder text at 4.48:1, a label on an element that cannot carry
one, an unsuitable role on the evidence sheet, and a table that overflowed at 320 px
with wide text spacing.

**What it does not show:** nobody has used the page with a screen reader yet, and
automated rules find only some problems. Sessions end after eight hours without a
warning, which we treat as a security limit. Saved work opens again after signing in.

## Not measured yet

| Measure                              | Plan item |
| ------------------------------------ | --------- |
| Final answer speed, load, and memory | 8.2       |
| Variation, and a second live model   | 5.5       |
| Availability and recovery time       | 6.4       |
| Use with a screen reader             | 8.1       |

## Measuring a live model

`pnpm eval:live-model` asks the three supported cross-source questions for all
customers and for two single accounts, plus one case with hostile text in the
records: ten cases, by default three times each. It reports accepted plans and
hypotheses, citations that match supplied evidence, response time, tokens, and
cost.

`pnpm eval:questions` measures reading and explanations on the company of 200
customers, and [compares models](../evals/questions/question-set.md#comparing-models)
over several runs.

Results use Gemini's free tier, so they cost nothing to reproduce. Create a key in
[Google AI Studio](https://aistudio.google.com/) in a project **without billing**,
since the same key is charged once billing is on, and load it from `.env`:

```bash
set -a; source .env; set +a
pnpm eval:live-model --provider gemini --model gemini-3.5-flash-lite --free --repeats 1
```

One repeat makes 20 calls, two per case. Free daily limits are set per model and
project and can be as low as 20 requests, so run each model at most once a day;
AI Studio shows the current limits. Daily quotas reset at midnight Pacific time.
Each run takes about five minutes, because it pauses to stay within per-minute
limits. If the provider still refuses a call, the run stops, is marked
incomplete, and reports the provider's reason. Google may use free-tier content
to improve its products, so send synthetic data only.

For a paid model, replace `--free` with `--input-price`, `--output-price` (USD per
million tokens), and `--max-usd`. The run stops before any call whose highest
possible cost would pass that limit.

## Adding a result

Record the date, commit, environment, data size, and command. Keep earlier
figures so progress stays visible, and keep results that got worse.
