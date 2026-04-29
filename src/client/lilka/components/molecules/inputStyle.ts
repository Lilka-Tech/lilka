import type { CSSProperties } from 'react';

/**
 * Shared base style forinputs/textareas.
 * Mirrors the mock's `inputStyle` (agent-config.jsx:216-220).
 * Use as `style={inputStyle}` or spread `style={{ ...inputStyle, ... }}`.
 */
export const inputStyle: CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  height: 30,
  padding: '0 10px',
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  fontSize: 12.5,
  color: 'var(--lk-fg)',
  outline: 'none',
};
