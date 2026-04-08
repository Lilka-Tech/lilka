import React from 'react';
import { createRoot } from 'react-dom/client';

function App() {
  return <div style={{ color: 'white', padding: 32 }}>Lilka App Shell — scaffold OK</div>;
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
