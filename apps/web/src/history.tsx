import { useState } from 'react';
import type { SavedInvestigations } from '@executive-bi/schemas';
import { customerScope, dayLabel, monthLabel } from './format.ts';
import { linkTo } from './link.ts';
import type { RequestState } from './use-request.ts';

/** The user's saved investigations, each at its own link. */
export function History({
  state: { busy, message, answer: saved },
  names,
  currentId,
  onOpen,
}: {
  state: RequestState<SavedInvestigations>;
  names: ReadonlyMap<string, string>;
  currentId: string | undefined;
  onOpen: (id: string) => void;
}) {
  const [search, setSearch] = useState('');
  const text = search.trim().toLowerCase();
  const matches = (saved ?? []).filter(({ month, permittedCustomerIds }) =>
    `${monthLabel(month)} ${customerScope(permittedCustomerIds, names)}`
      .toLowerCase()
      .includes(text),
  );
  return (
    <nav
      className="history-panel"
      aria-label="Past investigations"
      aria-busy={busy}
    >
      {message && <p role="status">{message}</p>}
      {saved?.length === 0 && (
        <p className="field-help">Your investigations will appear here.</p>
      )}
      {saved && saved.length > 0 && (
        <input
          type="search"
          aria-label="Search investigations"
          placeholder="Search by month or customer"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      )}
      <ul>
        {matches.map(
          ({ investigationId, month, permittedCustomerIds, createdAt }) => (
            <li key={investigationId}>
              <a
                href={linkTo(investigationId)}
                aria-current={
                  currentId === investigationId ? 'page' : undefined
                }
                onClick={() => onOpen(investigationId)}
              >
                <span>{monthLabel(month)}</span>
                <small>
                  {customerScope(permittedCustomerIds, names)}, asked{' '}
                  {dayLabel(createdAt)}
                </small>
              </a>
            </li>
          ),
        )}
      </ul>
      {saved && saved.length > 0 && matches.length === 0 && (
        <p className="field-help">No matching investigations.</p>
      )}
    </nav>
  );
}
