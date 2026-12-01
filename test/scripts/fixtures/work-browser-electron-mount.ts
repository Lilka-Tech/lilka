import '@/client/lilka/globals.css';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { WorkBrowserPanel } from '@/client/lilka/features/projects/views/browser/WorkBrowserPanel';

localStorage.setItem(
  'lilka:work-browser-tabs:project:electron-smoke',
  JSON.stringify({
    tabs: [{ id: 'smoke', url: `${location.origin}/first`, title: 'Fixture' }],
    activeTabId: 'smoke',
  }),
);
const host = document.querySelector('#smoke');
if (!host) throw new Error('Missing browser fixture host');
createRoot(host).render(
  React.createElement(WorkBrowserPanel, {
    projectId: 'electron-smoke',
    visible: true,
  }),
);
