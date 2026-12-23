import { useState } from 'react';
import { linkTo } from './link.ts';
import { Popover } from './popover.tsx';

/** Sharing is off until the owner turns it on, and can be turned off again. */
export function Share({
  id,
  shared,
  onChange,
}: {
  id: string;
  shared: boolean;
  onChange: (shared: boolean) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const link = linkTo(id);
  async function run(work: () => Promise<string>) {
    setBusy(true);
    setMessage('');
    try {
      setMessage(await work());
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Something went wrong.',
      );
    }
    setBusy(false);
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      return 'Link copied.';
    } catch {
      return 'Copying failed. Select the link above instead.';
    }
  }
  return (
    <div className="share">
      <Popover
        name="Share this investigation"
        className="plain"
        label={shared ? 'Shared' : 'Share'}
      >
        {() => (
          <>
            <p>
              {shared
                ? 'People who can currently see all of its customers and documents can read this investigation. They cannot add to it.'
                : 'Only you can open this investigation. If you share it, people who can see all of its customers and documents can read it, but not add to it.'}
            </p>
            {shared && <input readOnly aria-label="Link" value={link} />}
            <div className="popover-actions">
              {shared && (
                <button
                  type="button"
                  className="plain"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await onChange(false);
                      return 'Sharing stopped. The link now works only for you.';
                    })
                  }
                >
                  Stop sharing
                </button>
              )}
              <button
                type="button"
                className="primary-button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    if (!shared) await onChange(true);
                    return copy();
                  })
                }
              >
                {shared ? 'Copy link' : 'Share and copy link'}
              </button>
            </div>
            <p role="status">{message}</p>
          </>
        )}
      </Popover>
    </div>
  );
}
