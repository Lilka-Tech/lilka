import React from 'react';
import { createRoot } from 'react-dom/client';
import { Workspace } from './components/pages/Workspace/Workspace';
import { TRPCProvider } from './service';
import './tokens/tokens.css';

const rootElement = document.getElementById('root');

if (rootElement) {
  createRoot(rootElement).render(
    <React.StrictMode>
      <TRPCProvider>
        <Workspace />
      </TRPCProvider>
    </React.StrictMode>,
  );
}
