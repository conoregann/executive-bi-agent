import type { ReactNode } from 'react';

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
      onClick={(event) => {
        event.currentTarget.focus();
        onClick();
      }}
      aria-controls="trail"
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
