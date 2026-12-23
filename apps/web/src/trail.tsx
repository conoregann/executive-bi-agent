import { useEffect, useRef, type ReactNode } from 'react';
import type { InvestigationEvidence } from '@executive-bi/schemas';
import { CopyMarkdownButton } from './copy-markdown.tsx';
import { monthLabel } from './format.ts';
import { MarkdownContent } from './markdown.tsx';
import {
  calculationLines,
  dayLabel,
  queryLabel,
  queryValue,
  sourceRecords,
  type SourceRecord,
} from './trail-content.ts';
import type { Investigation, TrailTarget } from './use-investigation.ts';

/** Follows one figure from the answer to the records behind it. */
export function Trail({
  target,
  state: { busy, message, answer: items },
  sheet,
  onClose,
}: {
  target: TrailTarget;
  state: Investigation['evidence'];
  /** Covers the page on narrow screens instead of sitting beside it. */
  sheet: boolean;
  onClose: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<Element>(null);
  useEffect(() => {
    // The trail also opens by itself; then focus stays where it is.
    const active = document.activeElement;
    if (active?.getAttribute('aria-controls') !== 'trail') return;
    opener.current = active;
    heading.current?.focus();
  }, [target]);
  function close() {
    const button = opener.current;
    onClose();
    // The page behind a sheet accepts focus again once it has closed.
    requestAnimationFrame(() => {
      if (button instanceof HTMLElement) button.focus();
    });
  }
  return (
    <aside
      className="trail"
      id="trail"
      aria-labelledby="trail-heading"
      aria-busy={busy}
      role={sheet ? 'dialog' : undefined}
      aria-modal={sheet || undefined}
      onKeyDown={(event) => {
        if (event.key === 'Escape') close();
      }}
    >
      <div className="trail-body">
        <header>
          <h2 id="trail-heading" ref={heading} tabIndex={-1}>
            {target.title}
          </h2>
          <button type="button" className="trail-close" onClick={close}>
            Close
          </button>
        </header>
        <p role="status">{message}</p>
        {items && <Steps target={target} items={items} />}
      </div>
    </aside>
  );
}

function Steps({
  target,
  items,
}: {
  target: TrailTarget;
  items: readonly InvestigationEvidence[];
}) {
  const [root, ...inputs] = items;
  if (!root) return null;
  const queries = items.filter((item) => item.type === 'metric_query');
  const lines = calculationLines(root, inputs, target);
  const records = sourceRecords(queries, target);
  const excerpt =
    root.type === 'document_chunk' && typeof root.content.excerpt === 'string'
      ? root.content.excerpt
      : undefined;
  return (
    <>
      <ol className="trail-steps">
        {target.claim && (
          <Step name="Answer">
            <p>
              <Marked text={target.claim} value={target.value} />
            </p>
          </Step>
        )}
        {lines.length > 0 && (
          <Step name="Calculation">
            <dl className="sum">
              {lines.map(({ label, value, result }) => (
                <div key={label} className={result ? 'result' : undefined}>
                  <dt>{label}</dt>
                  <dd>
                    <Marked text={value} value={target.value} />
                  </dd>
                </div>
              ))}
            </dl>
          </Step>
        )}
        {queries.length > 0 && (
          <Step name={queries.length > 1 ? 'Queries' : 'Query'}>
            {queries.map((item) => {
              const value = queryValue(item, target);
              return (
                <p key={item.evidenceId}>
                  {item.source === 'synthetic_operational_records'
                    ? `${String(item.scope.source)} records for ${monthLabel(String(item.scope.month))} and the month before`
                    : queryLabel(item)}
                  {value && (
                    <>
                      {': '}
                      <Marked text={value} value={target.value} />
                    </>
                  )}
                </p>
              );
            })}
          </Step>
        )}
        {excerpt !== undefined && (
          <Step name="Document">
            <MarkdownContent text={excerpt} />
            <CopyMarkdownButton text={excerpt} />
          </Step>
        )}
        <Step name={records.length > 0 ? 'Source records' : 'Source'}>
          <Records records={records} value={target.value} />
          {(queries.length > 0 ? queries.slice(0, 1) : [root]).map((item) => (
            <p className="trail-note" key={item.evidenceId}>
              {item.source}
              {typeof item.scope.sourceStatus === 'string' &&
                `, ${item.scope.sourceStatus}`}
              , updated {dayLabel(item.freshness)}
              {item.integrity === 'warning' && '. Some data is missing.'}
            </p>
          ))}
        </Step>
      </ol>
      <details className="trail-technical">
        <summary>Technical details</summary>
        {items.map((item) => (
          <div key={item.evidenceId}>
            <h3>
              {item.evidenceId}, {item.sourceRef}
            </h3>
            <pre tabIndex={0}>
              {JSON.stringify(
                {
                  integrity: item.integrity,
                  scope: item.scope,
                  content: item.content,
                },
                null,
                2,
              )}
            </pre>
          </div>
        ))}
      </details>
    </>
  );
}

function Step({ name, children }: { name: string; children: ReactNode }) {
  return (
    <li>
      <h3>{name}</h3>
      {children}
    </li>
  );
}

/** A few records are listed at once; more open by month. */
function Records({
  records,
  value,
}: {
  records: readonly SourceRecord[];
  value: string | undefined;
}) {
  const months = [...new Set(records.map((record) => record.month))]
    .sort()
    .reverse();
  const collapsed = records.length > 6;
  return months.map((month) => {
    const rows = records.filter((record) => record.month === month);
    const table = (
      <table>
        <caption className={collapsed ? 'sr-only' : undefined}>
          {monthLabel(month)}
        </caption>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th scope="row">
                {row.name}
                <small>{row.detail}</small>
              </th>
              <td className="amount">
                <Marked text={row.value} value={value} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );
    return !collapsed ? (
      <div key={month}>{table}</div>
    ) : (
      <details key={month}>
        <summary>
          {rows.length} records for {monthLabel(month)}
        </summary>
        {table}
      </details>
    );
  });
}

/** Highlights the traced figure wherever it appears, with or without a sign. */
function Marked({ text, value }: { text: string; value: string | undefined }) {
  const figure = value?.replace(/^[−+]/u, '');
  if (!figure) return text;
  const at = text.indexOf(figure);
  const next = text[at + figure.length] ?? '';
  // €1,670 is not part of €1,670.50 or €1,670,000.
  if (
    at < 0 ||
    /\d/u.test(next) ||
    /^[.,]\d/u.test(text.slice(at + figure.length))
  )
    return text;
  const start = /[−+]/u.test(text[at - 1] ?? '') ? at - 1 : at;
  return (
    <>
      {text.slice(0, start)}
      <mark>{text.slice(start, at + figure.length)}</mark>
      {text.slice(at + figure.length)}
    </>
  );
}
