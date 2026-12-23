import { useState } from 'react';
import type { InvestigationOptions } from '@executive-bi/schemas';
import { createRoot } from 'react-dom/client';
import { signOut } from './client.ts';
import { clearLink } from './link.ts';
import { SignIn } from './sign-in.tsx';
import './style.css';
import { Workspace } from './workspace.tsx';

function App() {
  const [options, setOptions] = useState<InvestigationOptions>();
  const [notice, setNotice] = useState('');
  if (!options)
    return (
      <SignIn
        notice={notice}
        onSignedIn={(available) => {
          setNotice('');
          setOptions(available);
        }}
      />
    );
  return (
    <Workspace
      options={options}
      onSignOut={() => {
        signOut().catch((error: Error) => setNotice(error.message));
        clearLink();
        setOptions(undefined);
      }}
    />
  );
}

createRoot(document.getElementById('root')!).render(<App />);
