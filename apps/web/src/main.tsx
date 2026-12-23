import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { signOut } from './client.ts';
import { SignIn } from './sign-in.tsx';
import './style.css';
import { Workspace } from './workspace.tsx';

function App() {
  const [signedIn, setSignedIn] = useState(false);
  const [notice, setNotice] = useState('');
  if (!signedIn)
    return (
      <SignIn
        notice={notice}
        onSignedIn={() => {
          setNotice('');
          setSignedIn(true);
        }}
      />
    );
  return (
    <Workspace
      onSignOut={() => {
        signOut().catch((error: Error) => setNotice(error.message));
        setSignedIn(false);
      }}
    />
  );
}

createRoot(document.getElementById('root')!).render(<App />);
