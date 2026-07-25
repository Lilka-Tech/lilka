import type { CSSProperties } from 'react';

export const IMPROVEMENT_MANAGER_AGENT_NAME = 'Improvement Manager';
export const SELF_IMPROVEMENT_AGENCY_NAME = 'Self Improvement';

export const improvementPanelStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
};

export const improvementScrollStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
  overflowX: 'hidden',
};

export const improvementContentStyle: CSSProperties = {
  padding: '20px clamp(16px, 4vw, 28px)',
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
  minWidth: 0,
  maxWidth: 820,
  margin: '0 auto',
  width: '100%',
  boxSizing: 'border-box',
};

export const improvementCardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  background: 'var(--lk-panel)',
  padding: 14,
};

export const improvementLabelStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  fontWeight: 600,
  textTransform: 'uppercase',
  letterSpacing: 0.3,
};

export const improvementSectionTitleStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 700,
  color: 'var(--lk-fg)',
};
