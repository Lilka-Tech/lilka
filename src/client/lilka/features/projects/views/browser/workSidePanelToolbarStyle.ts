import type { CSSProperties } from 'react';

/** Shared bottom toolbar band for work side panel (files explorer, browser, etc.). */
export const workSidePanelToolbarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  minHeight: 38,
  padding: '4px 8px',
  borderTop: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-3)',
  WebkitBackdropFilter: 'blur(var(--lk-glass-blur)) saturate(var(--lk-glass-saturate))',
  backdropFilter: 'blur(var(--lk-glass-blur)) saturate(var(--lk-glass-saturate))',
  flexShrink: 0,
};
