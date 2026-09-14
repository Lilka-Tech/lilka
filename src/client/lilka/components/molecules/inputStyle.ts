import type { CSSProperties } from 'react';

/** Native select styling lives in `form-controls.css` (`.lk-select`). */
export const SELECT_CLASS = 'lk-select lk-control-compact';

export const selectStyle: CSSProperties = {
  width: '100%',
  minWidth: 0,
  boxSizing: 'border-box',
};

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

/** Multi-line fields need vertical padding; `inputStyle` keeps `paddingBlock: 0` for compact single-line controls. */
export const textareaStyle: CSSProperties = {
  ...inputStyle,
  height: 'auto',
  minHeight: 90,
  padding: '8px 10px',
  resize: 'vertical',
  lineHeight: 1.45,
};
