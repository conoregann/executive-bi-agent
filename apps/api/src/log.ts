import { AsyncLocalStorage } from 'node:async_hooks';

export type LogEntry = { event: string } & Record<string, unknown>;
export type Log = (entry: LogEntry) => void;

/** Writes one JSON object per line for a log collector to read. */
export const writeLog: Log = (entry) =>
  void process.stdout.write(
    `${JSON.stringify({ time: new Date().toISOString(), ...entry })}\n`,
  );

const requests = new AsyncLocalStorage<Log>();

/** Runs a request so that failures reported inside it carry its request ID. */
export function withRequestLog<T>(log: Log, run: () => T): T {
  return requests.run(log, run);
}

/** Records a failure that the application handles without returning an error. */
export function reportStepFailure(step: string, error: unknown): void {
  requests.getStore()?.({
    event: 'step_failed',
    step,
    error: describeError(error),
  });
}

/**
 * Keeps what locates a fault. Messages are left out because database, model,
 * and validation errors can quote questions, evidence, or credentials.
 */
export function describeError(error: unknown) {
  if (!(error instanceof Error)) return { name: typeof error };
  const cause = codeOf(error.cause);
  return {
    name: error.name,
    code: codeOf(error),
    ...(cause === undefined ? {} : { causeCode: cause }),
    stack: (error.stack ?? '')
      .replace(error.message, '')
      .split('\n')
      .filter((line) => /^ {4}at .+:\d+:\d+\)?$/u.test(line))
      .map((line) => line.trim()),
  };
}

function codeOf(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' && /^\w{1,50}$/u.test(code)
    ? code
    : undefined;
}
