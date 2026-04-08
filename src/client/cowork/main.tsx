import React from 'react';
import { createRoot } from 'react-dom/client';
import { Workspace } from './components/pages/Workspace/Workspace';
import { AuthProvider } from '@/client/shared/contexts/AuthContext';
import { TRPCProvider } from '@/client/shared/service';
import '@/client/shared/tokens/tokens.css';

const rootElement = document.getElementById('root');

if (rootElement) {
  createRoot(rootElement).render(
    <React.StrictMode>
      <TRPCProvider>
        <AuthProvider>
          <Workspace />
        </AuthProvider>
      </TRPCProvider>
    </React.StrictMode>,
  );
}
