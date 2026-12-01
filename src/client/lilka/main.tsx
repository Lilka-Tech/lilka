import { initializeUiLanguage } from './i18n';
import '@vscode/codicons/dist/codicon.css';
import './globals.css';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';

const globalWithLitWarnings = globalThis as typeof globalThis & { litIssuedWarnings?: Set<string> };
globalWithLitWarnings.litIssuedWarnings ??= new Set();
globalWithLitWarnings.litIssuedWarnings.add('dev-mode');

initializeUiLanguage();

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('Root element #root not found');
createRoot(rootEl).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
