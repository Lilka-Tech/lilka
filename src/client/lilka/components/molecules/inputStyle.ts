import type { CSSProperties } from 'react';

/**
 * Shared base style for inputs/textareas.
 * Compact desktop product input baseline.
 * Use as `style={inputStyle}` or spread `style={{ ...inputStyle, ... }}`.
 */
export const inputStyle: CSSProperties = {
  width: '100%',
  minWidth: 0,
  boxSizing: 'border-box',
  height: 32,
  minHeight: 32,
  paddingBlock: 0,
  paddingInline: 10,
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  fontSize: 12,
  lineHeight: 1.4,
  color: 'var(--lk-fg)',
  outline: 'none',
};
