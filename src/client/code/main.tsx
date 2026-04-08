import React from 'react';
import { createRoot } from 'react-dom/client';
import { AuthProvider } from '@/client/shared/contexts/AuthContext';
import { TRPCProvider } from '@/client/shared/service';
import '@/client/shared/tokens/tokens.css';

function App() {
  return (
    <div style={{ width: '100%', height: '100%', background: 'var(--surface-basis)', color: 'var(--on-surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'var(--font-family-base)' }}>
      <h1>Lilka Code — Scaffold</h1>
    </div>
  );
}

const root = createRoot(document.getElementById('root')!);
root.render(
  <React.StrictMode>
    <TRPCProvider>
      <AuthProvider>
        <App />
      </AuthProvider>
    </TRPCProvider>
  </React.StrictMode>,
);
