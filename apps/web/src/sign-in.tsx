import { useEffect, useState } from 'react';
import type { InvestigationOptions } from '@executive-bi/schemas';
import { login, readDemo, readOptions, startVisit } from './client.ts';

export function SignIn({
  notice,
  onSignedIn,
}: {
  /** Why the last sign-out was incomplete, if it was. */
  notice: string;
  onSignedIn: (options: InvestigationOptions) => void;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const [demo, setDemo] = useState(false);
  useEffect(() => {
    // Without an answer, the form still works.
    readDemo().then(setDemo, () => {});
  }, []);
  const alert = error ?? notice;
  async function enter(open: () => Promise<void>) {
    setError('');
    try {
      await open();
      onSignedIn(await readOptions());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Sign in failed.');
    }
  }
  return (
    <main className="signin-page">
      <form
        className="signin-form"
        onSubmit={(event) => {
          event.preventDefault();
          void enter(() => login(username, password));
        }}
      >
        <h1>MRR analysis</h1>
        {demo && (
          <>
            <p>
              Explore a fictional company. All of its data is synthetic, and you
              need no account.
            </p>
            <button
              type="button"
              className="primary-button"
              onClick={() => void enter(startVisit)}
            >
              Try the demo
            </button>
            <p>
              Other visitors cannot see your questions, unless you share them.
              They are deleted after a day, and reloading the page starts again.
              Do not enter anything private: an AI provider may receive what you
              type.
            </p>
          </>
        )}
        <p>
          {demo
            ? 'Or sign in with an account.'
            : 'Sign in to investigate your customer scope.'}
        </p>
        <label className="field-label">
          Username
          <input
            autoComplete="username"
            required
            value={username}
            onChange={(event) => setUsername(event.target.value)}
          />
        </label>
        <label className="field-label">
          Password
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        <button className={demo ? undefined : 'primary-button'}>Sign in</button>
        {alert && <p role="alert">{alert}</p>}
      </form>
    </main>
  );
}
