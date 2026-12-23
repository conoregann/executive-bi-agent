import { useState } from 'react';
import type { InvestigationOptions } from '@executive-bi/schemas';
import { login, readOptions } from './client.ts';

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
  const alert = error ?? notice;
  return (
    <main className="signin-page">
      <form
        className="signin-form"
        onSubmit={async (event) => {
          event.preventDefault();
          setError('');
          try {
            await login(username, password);
            onSignedIn(await readOptions());
          } catch (reason) {
            setError(
              reason instanceof Error ? reason.message : 'Sign in failed.',
            );
          }
        }}
      >
        <h1>MRR analysis</h1>
        <p>Sign in to investigate your customer scope.</p>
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
        <button className="primary-button">Sign in</button>
        {alert && <p role="alert">{alert}</p>}
      </form>
    </main>
  );
}
