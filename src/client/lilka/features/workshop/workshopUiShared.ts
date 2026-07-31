import type { CSSProperties } from 'react';

export {
  HARNESS_PAGE_GROUP_GAP,
  HARNESS_SECTION_GAP,
  harnessEntityGridStyle,
  harnessEntityItemStyle,
  harnessPageGroupDescStyle,
  harnessPageGroupHeaderStyle,
  harnessPageGroupStyle,
  harnessPageGroupTitleStyle,
  harnessSectionBodyStyle,
  harnessSectionCardStyle,
  harnessSectionDescStyle,
  harnessSectionHeaderStyle,
  harnessSectionTitleStyle,
} from '@/client/lilka/features/projects/harnessUiShared';

/** Scrollable main content panel for Workshop (centered, max 900px). */
export const workshopContentStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  overflow: 'auto',
  padding: 20,
};

/** Inner wrapper that constrains content width and centers it. */
export const workshopContentInnerStyle: CSSProperties = {
  width: '100%',
  maxWidth: 900,
  marginInline: 'auto',
  display: 'flex',
  flexDirection: 'column',
  gap: 20,
};

/** Section card matching Harness pattern: border, borderRadius 10, panel bg. */
export const workshopSectionCardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  background: 'var(--lk-panel)',
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  overflow: 'hidden',
};

/** Section card header with padding and flex layout. */
export const workshopSectionHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  padding: '16px 16px 0',
  minWidth: 0,
};

/** Section card body with consistent padding and gap. */
export const workshopSectionBodyStyle: CSSProperties = {
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  minWidth: 0,
};

/** Grid for form field groups (responsive 2-col). */
export const workshopFieldGroupStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'minmax(160px, 1fr) minmax(260px, 2fr)',
  gap: 10,
};
