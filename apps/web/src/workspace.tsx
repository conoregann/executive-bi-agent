import { useState } from 'react';
import { EvidencePanel } from './evidence.tsx';
import { InvestigationView } from './investigation-view.tsx';
import { RequestPanel } from './request-panel.tsx';
import { useInvestigation } from './use-investigation.ts';

/** Everything a signed-in user sees. Unmounting it forgets all results. */
export function Workspace({ onSignOut }: { onSignOut: () => void }) {
  const investigation = useInvestigation();
  const [open, setOpen] = useState(true);
  const { busy, main, evidence } = investigation;
  return (
    <main className="workspace" data-panel-open={open}>
      <header className="topbar">
        <button
          className="panel-toggle"
          type="button"
          aria-label={open ? 'Hide request panel' : 'Show request panel'}
          aria-controls="request-panel"
          aria-expanded={open}
          title={open ? 'Hide request panel' : 'Show request panel'}
          onClick={() => setOpen((value) => !value)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d="M9 4v16" />
            {open && <path className="panel-toggle-fill" d="M4 5h4v14H4z" />}
          </svg>
        </button>
        <div className="topbar-title">
          <h1>MRR analysis</h1>
        </div>
        <button type="button" className="signout-button" onClick={onSignOut}>
          Sign out
        </button>
      </header>
      <RequestPanel investigation={investigation} open={open} />
      {!main.answer && !busy && !main.message && (
        <section className="empty-state" aria-label="Getting started">
          <h2>Start with a reporting month.</h2>
          <p>Results and supporting evidence will appear here.</p>
        </section>
      )}
      {main.answer && (
        <InvestigationView
          key={main.id}
          investigation={investigation}
          {...main.answer}
        />
      )}
      {(evidence.busy || evidence.message || evidence.answer) && (
        <EvidencePanel state={evidence} />
      )}
    </main>
  );
}
