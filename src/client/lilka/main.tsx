import React from 'react';
import { createRoot } from 'react-dom/client';
import './tokens/tokens.css';

function App() {
  return <div style={{ color: 'var(--on-surface)', padding: 32, background: 'var(--surface-basis)', height: '100%' }}>Lilka App Shell — shared moved OK</div>;
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
