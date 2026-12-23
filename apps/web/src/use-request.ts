import { useRef, useState } from 'react';

export type RequestState<Answer> = {
  busy: boolean;
  /** Progress, the outcome, or what went wrong. */
  message: string;
  /** The stored investigation, which exists even when it was blocked. */
  id?: string;
  answer?: Answer;
};

export type Request<Answer> = {
  state: RequestState<Answer>;
  /** Replaces the state and ignores any request still running. */
  set: (state?: RequestState<Answer>) => void;
  /** Resolves to whether this was still the latest request when it ended. */
  run: (
    progress: string,
    work: () => Promise<Omit<RequestState<Answer>, 'busy'>>,
  ) => Promise<boolean>;
};

const IDLE = { busy: false, message: '' };

/** The state of one kind of request. Only the latest one can change it. */
export function useRequest<Answer>(): Request<Answer> {
  const [state, setState] = useState<RequestState<Answer>>(IDLE);
  const latest = useRef(0);

  function set(next: RequestState<Answer> = IDLE) {
    latest.current += 1;
    setState(next);
  }

  async function run(
    progress: string,
    work: () => Promise<Omit<RequestState<Answer>, 'busy'>>,
  ) {
    set({ busy: true, message: progress });
    const version = latest.current;
    let result: Omit<RequestState<Answer>, 'busy'>;
    try {
      result = await work();
    } catch (error) {
      result = {
        message:
          error instanceof Error
            ? error.message
            : 'Request failed. Please try again.',
      };
    }
    if (version !== latest.current) return false;
    setState({ ...result, busy: false });
    return true;
  }

  return { state, set, run };
}
