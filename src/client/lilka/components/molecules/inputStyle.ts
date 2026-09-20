import type { CSSProperties } from 'react';

/** Native control classes live in `form-controls.css`. */
export const SELECT_CLASS = 'lk-select lk-control-compact';
export const INPUT_CLASS = 'lk-input lk-control-compact';
export const TEXTAREA_CLASS = 'lk-textarea lk-control-compact';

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
/** Prefer `className={INPUT_CLASS}` for hover/focus rings; keep this for legacy inline spreads. */
export const inputStyle: CSSProperties = {
  width: '100%',
  minWidth: 0,
  boxSizing: 'border-box',
  height: 36,
  minHeight: 36,
  paddingBlock: 0,
  paddingInline: 10,
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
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
