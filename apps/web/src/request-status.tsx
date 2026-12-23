import type { RequestState } from './use-request.ts';

/** Announces a request. Once its answer shows, only screen readers need it. */
export function RequestStatus({
  state: { message, answer },
}: {
  state: RequestState<unknown>;
}) {
  if (!message) return null;
  return (
    <p
      className={answer ? 'sr-only' : 'inline-status'}
      role="status"
      aria-live="polite"
    >
      {message}
    </p>
  );
}
