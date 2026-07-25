import type { CSSProperties } from 'react';

/** Root shell for a Console section — matches Workshop content panels. */
export const consoleViewRootStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
  background: 'var(--lk-bg)',
};

/** Horizontal split: optional list sidebar + main editor (Workshop bodyStyle). */
export const consoleBodyStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'row',
  overflow: 'hidden',
};

export const consoleMainStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
};

/** Scrollable tab panel — same as AgentConfigView / AgencyWorkshopView. */
export const consolePanelStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  overflowY: 'auto',
  overflowX: 'hidden',
  background: 'var(--lk-bg-2)',
};

export const consolePanelContentStyle: CSSProperties = {
  padding: 'clamp(12px, 4vw, 20px)',
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
  minWidth: 0,
  maxWidth: 820,
  margin: '0 auto',
  width: '100%',
  boxSizing: 'border-box',
};

export const consoleTabSectionsCss = `
.lk-console-tab-sections > * {
  flex-shrink: 0;
  min-width: 0;
}
`;
