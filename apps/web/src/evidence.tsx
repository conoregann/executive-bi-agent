import { useEffect, useRef, type ReactNode } from 'react';
import { CopyMarkdownButton } from './copy-markdown.tsx';
import { MarkdownContent } from './markdown.tsx';
import type { Investigation } from './use-investigation.ts';

export function EvidenceButton({
  onClick,
  className,
  children,
}: {
  onClick: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      className={className}
      type="button"
      onClick={onClick}
      aria-controls="evidence-detail"
    >
      {children}
    </button>
  );
}

export function EvidenceLinks({ children }: { children: ReactNode }) {
  return (
    <details className="citation-details">
      <summary>Sources</summary>
      <div className="citation-links">{children}</div>
    </details>
  );
}

/** The evidence opened last. It takes focus when it arrives. */
export function EvidencePanel({ state }: { state: Investigation['evidence'] }) {
  const { busy, message, answer: evidence } = state;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!busy) heading.current?.focus();
  }, [busy, message, evidence]);
  return (
    <section
      className="evidence-panel"
      id="evidence-detail"
      aria-labelledby="evidence-heading"
      aria-busy={busy}
    >
      <h2 id="evidence-heading" ref={heading} tabIndex={-1}>
        Evidence detail
      </h2>
      <p role="status">{message}</p>
      {evidence && (
        <>
          <h3>{evidence.sourceRef}</h3>
          <dl>
            <dt>Evidence ID</dt>
            <dd>{evidence.evidenceId}</dd>
            <dt>Source</dt>
            <dd>{evidence.source}</dd>
            <dt>Freshness</dt>
            <dd>{evidence.freshness}</dd>
            {typeof evidence.scope.sourceStatus === 'string' && (
              <>
                <dt>Source status</dt>
                <dd>{evidence.scope.sourceStatus}</dd>
              </>
            )}
            <dt>Integrity</dt>
            <dd>{evidence.integrity}</dd>
          </dl>
          <details className="evidence-technical">
            <summary>Technical scope</summary>
            <pre>{JSON.stringify(evidence.scope, null, 2)}</pre>
          </details>
          {evidence.type === 'document_chunk' &&
          typeof evidence.content.excerpt === 'string' ? (
            <>
              <h3>Supporting values or document excerpt</h3>
              <div className="evidence-document-excerpt">
                <MarkdownContent text={evidence.content.excerpt} />
                <CopyMarkdownButton text={evidence.content.excerpt} />
              </div>
            </>
          ) : (
            <>
              <h3>Supporting values or document excerpt</h3>
              <details className="evidence-technical">
                <summary>View structured values</summary>
                <pre>{JSON.stringify(evidence.content, null, 2)}</pre>
              </details>
            </>
          )}
        </>
      )}
    </section>
  );
}
