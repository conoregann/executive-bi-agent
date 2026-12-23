# Web Interface Guide

This folder owns the React/Vite presentation of the bounded synthetic MRR workflow. Follow the root `CLAUDE.md` and the executive web and answer contracts in `docs/architecture/`.

- Keep the interface unbranded. Use plain product language, short labels, and no promotional or generic AI copy.
- Prioritize the result: reporting period and scope, answer, drivers, breakdown, then supporting context. Put provenance, limitations, and the retained plan within easy reach without giving every detail equal visual weight.
- Follow the [answer mockup](../../docs/design/answer.html) and the design below for new and rebuilt screens.
- Design for desktop and narrow screens. Inputs, tables, citations, disclosures, statuses, and focus states must remain usable with a keyboard and screen reader.
- Keep Tailwind CSS in the Vite pipeline. Prefer existing React, semantic HTML, and small local styles; add libraries only when they solve a demonstrated need.
- Preserve exact scope, deterministic values, inspectable citations, token handling, and honest blocked or unavailable states. Synthetic fixtures and source records retain their provenance. The UI formats trusted values; it never computes metrics or invents explanations.

## Structure

- `use-request.ts` holds the state of one kind of request: busy, message, and answer. Only the latest request can change it. Use it for every new request.
- `use-investigation.ts` holds an investigation with its follow-ups and open evidence. `path-steps.ts` decides which steps a path holds, for new and saved ones alike. Components read it and never call the client themselves, except for sign-in and sign-out.
- `investigation-view.tsx` sets the reading order. Each section of the answer has its own file.
- `workspace.tsx` exists only while someone is signed in, so signing out discards every result, including answers still on their way.

## Design

The page reads like an audited ledger: state the answer, then let the reader trace any figure to its source. The traced figure is the one bold element, so keep everything around it quiet.

| Token     | Value     | Use                                                        |
| --------- | --------- | ---------------------------------------------------------- |
| `--ink`   | `#17233a` | Text, primary button, chart lines                          |
| `--muted` | `#56627a` | Labels and notes                                           |
| `--edge`  | `#7d899f` | Control borders and the dotted underline of a figure       |
| `--rule`  | `#d8dee8` | Lines between rows                                         |
| `--desk`  | `#f2f5f9` | The evidence trail only                                    |
| `--loss`  | `#b4232c` | Losses, always with a minus sign                           |
| `--gain`  | `#1d5fbf` | Gains, always with a plus sign                             |
| `--mark`  | `#ffe27a` | The figure being traced, wherever it appears; nothing else |

- **Type.** Instrument Sans throughout. Sizes are 14, 16, and 20 px, plus one headline of 32–52 px. Use tabular figures wherever amounts line up. Use sentence case, never all capitals.
- **Spacing.** 4, 8, 16, 24, 40, and 64 px. Separate sections with space and rows with rules. Do not put content in cards. Controls have 6 px corners and are at least 40 px high.
- **Question.** A typed question is read into a sentence whose month and customers are controls. The sentence is what runs, so it always shows the exact request.
- **Order.** Answer, movement, customers, reasons, what is unknown, trend. Each heading states the finding. Offer the next question under the finding it extends.
- **Figures.** A figure with evidence is a button with a dotted underline. Selecting it opens its trail: answer, calculation, query, source. The trail sits beside the answer from 1041 px and becomes a bottom sheet below that, closed by a button or Escape, which returns focus to the figure.
- **Movement chart.** Bars extend from a shared zero line, losses left and gains right, each with its amount. Do not draw monthly totals on the same scale, because they hide the changes.
- **Trend chart.** One line with its first, highest, and latest values labelled. Break it where a month has no complete data, and say so.
- **Amounts.** Write `€1,670`, with a real minus sign for losses. Write months as words.

## Tests

- `browser.test.mjs` covers behavior. `accessibility.test.mjs` checks WCAG 2.2 AA on every screen; add new screens to it.
- `visual.test.mjs` compares key screens with the pictures in `test/visual/`. It finds moved, missing, or recolored content, not hairline changes. After reviewing an intended change, run `pnpm --filter @executive-bi/web test:update-visuals` and look at the new pictures before committing them.
