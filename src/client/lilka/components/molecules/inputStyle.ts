import type { CSSProperties } from 'react';

/**
 * Shared base style for inputs/textareas.
 * Shared product input baseline with a touch-safe 44px target.
 * Use as `style={inputStyle}` or spread `style={{ ...inputStyle, ... }}`.
 */
export const inputStyle: CSSProperties = {
  width: '100%',
  minWidth: 0,
  boxSizing: 'border-box',
  height: 44,
  minHeight: 44,
  paddingBlock: 0,
  paddingInline: 12,
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  fontSize: 12.5,
  lineHeight: 1.4,
  color: 'var(--lk-fg)',
  outline: 'none',
};
