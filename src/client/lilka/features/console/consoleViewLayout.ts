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
  padding: 20,
  paddingBottom: 40,
  display: 'flex',
  flexDirection: 'column',
  gap: 20,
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

/** Section card wrapper — Harness-style bordered card. */
export const consoleSectionCardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  background: 'var(--lk-panel)',
  overflow: 'hidden',
};

/** Section card header area. */
export const consoleSectionHeaderStyle: CSSProperties = {
  padding: '20px 20px 0',
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
};

/** Section card body area. */
export const consoleSectionBodyStyle: CSSProperties = {
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
};

/** Section title text. */
export const consoleSectionTitleStyle: CSSProperties = {
  fontSize: 16,
  fontWeight: 700,
  color: 'var(--lk-fg)',
  margin: 0,
};

/** Section description text. */
export const consoleSectionDescStyle: CSSProperties = {
  fontSize: 13,
  color: 'var(--lk-fg-3)',
  lineHeight: 1.45,
  margin: 0,
};

/** Inline metrics row (flex wrap). */
export const consoleMetricRowStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 8,
};

/** Metric pill badge. */
export const consoleMetricPillStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
  padding: '4px 10px',
  fontSize: 11.5,
  fontWeight: 600,
  display: 'flex',
  gap: 4,
  alignItems: 'center',
};

/** Page-level header (no card, just spacing). */
export const consolePageHeaderStyle: CSSProperties = {
  marginBottom: 8,
};

/** Page-level title. */
export const consolePageTitleStyle: CSSProperties = {
  fontSize: 16,
  fontWeight: 700,
  color: 'var(--lk-fg-2)',
  margin: 0,
};

/** Page-level description. */
export const consolePageDescStyle: CSSProperties = {
  fontSize: 13,
  color: 'var(--lk-fg-3)',
  margin: '4px 0 0',
  lineHeight: 1.45,
};

/** Unified form label style matching Harness pattern. */
export const consoleLabelStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  fontWeight: 600,
};

/** Sidebar item button style (active/inactive). */
export const consoleSidebarItemStyle = (active: boolean): CSSProperties => ({
  width: '100%',
  border: active ? '1px solid var(--lk-border)' : '1px solid transparent',
  borderRadius: 8,
  padding: '11px 12px',
  display: 'flex',
  alignItems: 'flex-start',
  gap: 12,
  cursor: 'pointer',
  textAlign: 'left' as const,
  fontFamily: 'var(--lk-ff)',
  color: 'var(--lk-fg)',
  background: active ? 'var(--lk-panel)' : 'transparent',
  boxShadow: active ? 'var(--lk-sh-1)' : 'none',
});

/** Item name text in sidebar. */
export const consoleSidebarItemNameStyle: CSSProperties = {
  fontSize: 13,
  lineHeight: 1.35,
  fontWeight: 600,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

/** Item description text in sidebar. */
export const consoleSidebarItemDescStyle: CSSProperties = {
  fontSize: 11.5,
  lineHeight: 1.35,
  color: 'var(--lk-fg-3)',
  marginTop: 2,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

/** Panel section heading row (inside scrollable panels). */
export const consoleSectionHeadingStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 10,
  marginBottom: 4,
};
