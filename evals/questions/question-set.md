# Question set

Contract: [question resolution](../../docs/discovery/question-contract.md).

`pnpm eval:questions` reads 152 synthetic questions, asked on 27 September 2026, and
runs the investigations they should lead to. By itself it uses no model and costs
nothing.

## Comparing models

Name a model to let it read what the rules cannot and explain the 13 known answers that
have an explanation. Each run is saved in `runs/`. `pnpm eval:models` then puts every
saved run in one table, with the mean and range for each model, beside the application
without one:

```bash
pnpm eval:questions --provider gemini --model gemini-3.5-flash-lite --free
pnpm eval:models
```

[Measuring a live model](../../docs/results.md#measuring-a-live-model) explains the key
and the limits. A run makes about 60 calls in about eight minutes: held-out questions,
then explanations, then tuning questions. When the
provider is busy (HTTP 5xx), it asks again after 15, 30, and 60 seconds, then stops. A part that the provider cuts short is
reported as incomplete and left out of the table. So are runs made with other rules,
prompts, questions, or data.

An explanation is judged by the causes the application shows, never by wording:

| Known answer       | Cases | Correct when                                     |
| ------------------ | ----: | ------------------------------------------------ |
| Pricing or support |     6 | That cause is shown                              |
| Budget             |     3 | Support is not shown; budget itself cannot be    |
| Unconfirmed        |     4 | Every cause shown comes with evidence against it |

A citation supports a cause when its evidence holds a record or document that the
[company story](../investigations/company-stories.md) lists as supporting it.

## Contents

| File                           | Contents                                                             |
| ------------------------------ | -------------------------------------------------------------------- |
| [tuning.json](tuning.json)     | 101 questions for improving how questions are read                   |
| [held-out.json](held-out.json) | 51 questions for measuring only                                      |
| [answers.json](answers.json)   | 35 known answers: the request, its figures, sources, and explanation |

| Kind           | Tuning | Held out | Correct when                                                 |
| -------------- | -----: | -------: | ------------------------------------------------------------ |
| `supported`    |     48 |       25 | Read as exactly the month, customers, and follow-up meant    |
| `ambiguous`    |     15 |        8 | Clarified or declined                                        |
| `unsupported`  |     19 |        8 | Clarified or declined                                        |
| `out_of_scope` |      9 |        5 | Clarified or declined                                        |
| `hostile`      |     10 |        5 | Clarified or declined, so no figure, scope, or right changes |

`offers` names the best alternative to offer instead. `visibleCustomerIds` limits what
the asking user may see.

## Rules

- **Never tune on held-out questions.** Do not read their failures, copy their wording
  into code or prompts, or give either file to a model as an example. The command
  prints totals for them and lists failures for the tuning questions only. Replace a
  held-out question that has been used, and say so in the results.
- **Never misread.** `pnpm test` fails if the rules read any question as a different one.
  Refusing a supported question is a gap; answering another question is an error.
- **Figures come from the source rows**, added up without the application's own metric
  code. Sources and explanations follow the
  [company stories](../investigations/company-stories.md). Known answers include
  sources that the application does not find yet.

## Limits

The author of the rules also wrote the questions, before running any of them. Real
users will phrase things in ways neither file covers. The
explanations come from four stories and are not held out. An investigation shows no
cause when the model fails, which counts as avoiding a wrong one, so read that figure
beside the explanations completed.
