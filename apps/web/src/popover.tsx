import { useState, type ReactNode } from 'react';

/** A button that opens a panel below it. Escape or leaving it closes it. */
export function Popover({
  label,
  name,
  className,
  disabled = false,
  onOpen,
  children,
}: {
  label: ReactNode;
  /** The panel's name for assistive technology. */
  name: string;
  className: string;
  disabled?: boolean;
  onOpen?: () => void;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  function close() {
    button?.focus();
    setOpen(false);
  }
  return (
    <div
      className="popover"
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') close();
      }}
      onBlur={(event) => {
        const next = event.relatedTarget;
        // Selecting plain text in the panel moves focus nowhere.
        if (next && !event.currentTarget.contains(next)) setOpen(false);
      }}
    >
      <button
        ref={setButton}
        type="button"
        className={className}
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => {
          if (!open) onOpen?.();
          setOpen(!open);
        }}
      >
        {label}
      </button>
      {open && (
        <>
          <div className="popover-backdrop" onClick={close} />
          <div className="popover-panel" role="dialog" aria-label={name}>
            {children(close)}
          </div>
        </>
      )}
    </div>
  );
}
