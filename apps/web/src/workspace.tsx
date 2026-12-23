import { useEffect, useEffectEvent, useSyncExternalStore } from 'react';
import type { InvestigationOptions } from '@executive-bi/schemas';
import { InvestigationView } from './investigation-view.tsx';
import { linkedId } from './link.ts';
import { QuestionBar } from './question-bar.tsx';
import { Trail } from './trail.tsx';
import { useInvestigation, WIDE } from './use-investigation.ts';

function subscribeToWidth(onChange: () => void) {
  const query = matchMedia(WIDE);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

/** Everything a signed-in user sees. Unmounting it forgets all results. */
export function Workspace({
  options,
  onSignOut,
}: {
  options: InvestigationOptions;
  onSignOut: () => void;
}) {
  const investigation = useInvestigation();
  const { busy, main, trail, evidence, closeTrail } = investigation;
  const names = new Map(
    options.customers.map((item) => [item.customerId, item.customerName]),
  );
  const wide = useSyncExternalStore(
    subscribeToWidth,
    () => matchMedia(WIDE).matches,
  );
  // The address names the open investigation, also after Back or a reload.
  const follow = useEffectEvent(() => {
    const id = linkedId();
    if (id === main.id) return;
    if (id) void investigation.open(id);
    else investigation.reset();
  });
  useEffect(() => {
    follow();
    window.addEventListener('popstate', follow);
    return () => window.removeEventListener('popstate', follow);
  }, []);
  // A sheet covers the page, so nothing behind it can be reached.
  const covered = trail !== undefined && !wide;
  return (
    <main className="workspace" data-trail={trail !== undefined}>
      <QuestionBar
        investigation={investigation}
        options={options}
        names={names}
        covered={covered}
        onSignOut={onSignOut}
      />
      <div className="page" inert={covered}>
        {!main.answer && !busy && !main.message && (
          <section className="empty-state" aria-label="Getting started">
            <h2>Choose a month to see what changed.</h2>
            <p>The answer, and everything behind it, will appear here.</p>
          </section>
        )}
        {main.answer && (
          <InvestigationView
            key={main.id}
            investigation={investigation}
            customerNames={names}
            {...main.answer}
          />
        )}
      </div>
      {trail && (
        <Trail
          target={trail}
          state={evidence}
          sheet={covered}
          onClose={closeTrail}
        />
      )}
    </main>
  );
}
