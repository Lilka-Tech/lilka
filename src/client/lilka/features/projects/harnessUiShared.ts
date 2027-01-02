import type { CSSProperties } from 'react';

export const HARNESS_SECTION_GAP = 20;
export const HARNESS_PAGE_GROUP_GAP = 32;
export const HARNESS_PANEL_MIN_HEIGHT = 480;

// Shared frame for sibling project surfaces (Harness) so their
// content shares the same padding, max width and centered alignment instead of
// one hugging the left while another spans full width.
export const PROJECT_SURFACE_MAX_WIDTH = 1120;

export const projectSurfaceContainerStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflow: 'auto',
  padding: 20,
};

export const projectSurfaceContentStyle: CSSProperties = {
  width: '100%',
  maxWidth: PROJECT_SURFACE_MAX_WIDTH,
  marginInline: 'auto',
};

export const harnessPageStackStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: HARNESS_PAGE_GROUP_GAP,
  minWidth: 0,
};

export const harnessPageGroupStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: HARNESS_SECTION_GAP,
  minWidth: 0,
};

export const harnessPageGroupHeaderStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
};

export const harnessPageGroupTitleStyle: CSSProperties = {
  margin: 0,
  fontSize: 15,
  fontWeight: 700,
  letterSpacing: '-0.01em',
  color: 'var(--lk-fg-2)',
};

export const harnessPageGroupDescStyle: CSSProperties = {
  margin: 0,
  fontSize: 13,
  color: 'var(--lk-fg-3)',
  lineHeight: 1.45,
  maxWidth: 780,
};

export const harnessScopeChipsStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 6,
};

export const harnessScopeChipStyle: CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  padding: '3px 8px',
  borderRadius: 999,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg-2)',
};

export const harnessSectionCardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  background: 'var(--lk-panel)',
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  overflow: 'hidden',
  scrollMarginTop: 20,
};

export const harnessSectionHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  justifyContent: 'space-between',
  gap: 12,
  flexWrap: 'wrap',
  padding: '20px 20px 0',
  minWidth: 0,
};

export const harnessSectionTitleRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  gap: 10,
  minWidth: 0,
  flex: '1 1 260px',
};

export const harnessSectionTitleStyle: CSSProperties = {
  margin: 0,
  fontSize: 18,
  fontWeight: 700,
  color: 'var(--lk-fg)',
  lineHeight: 1.3,
};

export const harnessSectionDescStyle: CSSProperties = {
  margin: '2px 0 0',
  fontSize: 13,
  color: 'var(--lk-fg-3)',
  lineHeight: 1.45,
  overflowWrap: 'anywhere',
};

export const harnessSectionActionsStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  gap: 8,
  flexWrap: 'wrap',
  flex: '0 1 auto',
};

export const harnessSectionTabsStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  padding: '0 20px',
  borderTop: '1px solid var(--lk-border)',
  borderBottom: '1px solid var(--lk-border)',
  minWidth: 0,
  overflowX: 'auto',
  overflowY: 'hidden',
};

export const harnessSectionBodyStyle: CSSProperties = {
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  minWidth: 0,
};

export const harnessPanelBodyStyle = (minHeight = HARNESS_PANEL_MIN_HEIGHT): CSSProperties => ({
  ...harnessSectionBodyStyle,
  padding: 0,
  gap: 0,
  minHeight,
  maxHeight: '70vh',
  overflow: 'hidden',
  flex: '0 0 auto',
});

export const harnessEntityGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr)',
  gap: 8,
};

export const harnessRecordingGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
  gap: 12,
};

export const harnessEntityItemStyle: CSSProperties = {
  border: '1px solid var(--harness-row-border, var(--lk-border))',
  borderRadius: 8,
  background: 'var(--harness-row-background, var(--lk-panel))',
  padding: '14px 16px',
  minHeight: 70,
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  minWidth: 0,
};

export const harnessLinkedEntityStyle: CSSProperties = {
  ...harnessEntityItemStyle,
  flexDirection: 'row',
  flexWrap: 'wrap',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
};

export const harnessLinkedEntityHeaderStyle: CSSProperties = {
  flex: '1 1 220px',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  minWidth: 0,
};

export const harnessLinkedEntityActionsStyle: CSSProperties = {
  marginLeft: 'auto',
  justifyContent: 'flex-end',
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  flexWrap: 'wrap',
};

export const harnessMetricGridStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 8,
};

export const harnessMetricStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
  padding: '10px 12px',
  minWidth: 120,
};

export const harnessSyncBarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '10px 12px',
  borderRadius: 8,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  minHeight: 40,
};

export const harnessRelationSelectStyle: CSSProperties = {
  minWidth: 0,
  flex: '1 1 220px',
  maxWidth: 320,
  height: 32,
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-panel)',
  color: 'var(--lk-fg)',
  padding: '0 8px',
  fontSize: 12,
};

export const harnessRecordingCardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  padding: 14,
  background: 'var(--lk-panel)',
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  minWidth: 0,
};

export const harnessRecordingActionsStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flexWrap: 'wrap',
  marginTop: 'auto',
};

export const harnessRecordingSecondaryActionsStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  flexWrap: 'wrap',
  paddingLeft: 8,
  borderLeft: '1px solid var(--lk-border)',
};

export const harnessPageGroupSeparatorStyle: CSSProperties = {
  width: '60%',
  height: 1,
  margin: '0 auto',
  background: 'var(--lk-border)',
  border: 'none',
};

export const harnessMetricIconColors = {
  conversations: 'var(--lk-accent)',
  agents: 'var(--lk-ok)',
  agencies: 'var(--lk-info)',
  tasks: 'var(--lk-accent)',
  commands: 'var(--lk-fg-2)',
} as const;

export const harnessMetricValueStyle: CSSProperties = {
  fontSize: 18,
  fontWeight: 700,
  color: 'var(--lk-fg)',
  fontVariantNumeric: 'tabular-nums',
};

export const harnessMetricIconStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
};

export const harnessTocLineStyle: CSSProperties = {
  position: 'absolute',
  left: 7,
  top: 0,
  bottom: 0,
  width: 1,
  background: 'var(--lk-border)',
};
