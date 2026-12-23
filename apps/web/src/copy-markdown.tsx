import { useEffect, useRef, useState } from 'react';

export function CopyMarkdownButton({ text }: { text: string }) {
  const [status, setStatus] = useState<'copied' | 'failed' | ''>('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  async function copyMarkdown() {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(text);
      setStatus('copied');
    } catch {
      setStatus('failed');
    }
    timer.current = setTimeout(() => setStatus(''), 2000);
  }

  return (
    <span className="copy-markdown-wrap">
      <button
        className="copy-markdown"
        type="button"
        aria-label="Copy source as Markdown"
        title={status === 'copied' ? 'Copied Markdown' : 'Copy Markdown'}
        onClick={() => void copyMarkdown()}
      >
        {status === 'copied' ? (
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="m4 10 4 4 8-8" />
          </svg>
        ) : (
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <rect x="7" y="6" width="9" height="11" rx="1.5" />
            <path d="M12 6V4.5A1.5 1.5 0 0 0 10.5 3h-6A1.5 1.5 0 0 0 3 4.5v8A1.5 1.5 0 0 0 4.5 14H7" />
          </svg>
        )}
      </button>
      <span className="copy-feedback" role="status" aria-live="polite">
        {status === 'copied'
          ? 'Copied'
          : status === 'failed'
            ? 'Copy failed'
            : ''}
      </span>
    </span>
  );
}
