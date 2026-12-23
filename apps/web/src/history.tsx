import { useState } from 'react';
import { customerScope, monthLabel } from './format.ts';
import type { HistoryEntry } from './use-investigation.ts';

export function History({
  history,
  names,
  currentId,
  busy,
  onReopen,
}: {
  history: readonly HistoryEntry[];
  names: ReadonlyMap<string, string>;
  currentId: string | undefined;
  busy: boolean;
  onReopen: (entry: HistoryEntry) => void;
}) {
  const [search, setSearch] = useState('');
  const matches = history.filter(({ main }) => {
    const { month, permittedCustomerIds } = main.answer.answer.scope;
    return `${monthLabel(month)} ${customerScope(permittedCustomerIds, names)}`
      .toLowerCase()
      .includes(search.toLowerCase());
  });
  return (
    <nav className="history-panel" aria-label="Past investigations">
      <p className="field-help">Kept until you reload or sign out.</p>
      {history.length > 0 && (
        <input
          type="search"
          aria-label="Search investigations"
          placeholder="Search history"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      )}
      {history.length === 0 && (
        <p className="field-help">Your investigations will appear here.</p>
      )}
      {matches.map((entry) => (
        <button
          type="button"
          key={entry.main.id}
          disabled={busy}
          aria-current={currentId === entry.main.id ? 'page' : undefined}
          onClick={() => onReopen(entry)}
        >
          <span>{monthLabel(entry.main.answer.answer.scope.month)}</span>
          <small>
            {customerScope(
              entry.main.answer.answer.scope.permittedCustomerIds,
              names,
            )}
          </small>
        </button>
      ))}
      {history.length > 0 && matches.length === 0 && (
        <p className="field-help">No matching investigations.</p>
      )}
    </nav>
  );
}
