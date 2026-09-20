import { initializeUiLanguage } from './i18n';
import '@vscode/codicons/dist/codicon.css';
import './globals.css';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';

// #region agent log
fetch('http://127.0.0.1:7458/ingest/e4441d6a-1523-4df8-be51-b735a8259798', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-Debug-Session-Id': '853203' },
  body: JSON.stringify({
    sessionId: '853203',
    runId: import.meta.env.VITE_LILKA_DEBUG_BOOT_RUN_ID ?? 'pre-fix',
    hypothesisId: 'E',
    location: 'src/client/lilka/main.tsx',
    message: 'renderer-main-module-eval',
    data: { navigationStartMs: Math.round(performance.now()) },
    timestamp: Date.now(),
  }),
}).catch(() => {});
// #endregion

initializeUiLanguage();

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('Root element #root not found');
createRoot(rootEl).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
