import type { CSSProperties } from 'react';
import { EDITOR_TAB_WIDTH } from './editorTabMetrics';

export const EDITOR_TAB_HEIGHT = 36;

export const editorTabsBarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'flex-end',
  minWidth: 0,
  height: 40,
  minHeight: 40,
  maxHeight: 40,
  flexShrink: 0,
  padding: '4px 4px 0',
  boxSizing: 'border-box',
  background: 'var(--lk-bg-2)',
  borderBottom: '1px solid var(--lk-border)',
};

/** Tabs hoisted into the work side-panel title band (inside the active menu segment). */
export const editorTabsBarDockedStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  minWidth: 0,
  height: 28,
  minHeight: 28,
  maxHeight: 28,
  flex: 1,
  padding: 0,
  boxSizing: 'border-box',
  background: 'transparent',
  borderBottom: 0,
};

export const editorTabsScrollStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  alignItems: 'flex-end',
  gap: 2,
  overflowX: 'auto',
  overflowY: 'hidden',
  scrollbarWidth: 'none',
};

export const editorTabsScrollDockedStyle: CSSProperties = {
  ...editorTabsScrollStyle,
  alignItems: 'center',
  alignSelf: 'stretch',
  height: '100%',
};

export const editorTabAddButtonStyle: CSSProperties = {
  display: 'grid',
  placeItems: 'center',
  alignSelf: 'flex-end',
  width: 32,
  minWidth: 32,
  height: EDITOR_TAB_HEIGHT,
  padding: 0,
  flexShrink: 0,
  boxSizing: 'border-box',
  border: 0,
  borderRadius: 6,
  background: 'transparent',
  color: 'var(--lk-fg-3)',
  cursor: 'pointer',
};

export const editorTabAddButtonDockedStyle: CSSProperties = {
  ...editorTabAddButtonStyle,
  alignSelf: 'center',
  width: 28,
  minWidth: 28,
  height: 24,
};

export function editorTabsScrollStyleFor(docked: boolean): CSSProperties {
  return docked ? editorTabsScrollDockedStyle : editorTabsScrollStyle;
}

export function editorTabAddButtonStyleFor(docked: boolean): CSSProperties {
  return docked ? editorTabAddButtonDockedStyle : editorTabAddButtonStyle;
}

export function editorTabStyle(selected: boolean, monospace = false, docked = false): CSSProperties {
  const height = docked ? 24 : EDITOR_TAB_HEIGHT;
  return {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    padding: docked ? '0 8px' : '0 10px',
    width: EDITOR_TAB_WIDTH,
    minWidth: EDITOR_TAB_WIDTH,
    maxWidth: EDITOR_TAB_WIDTH,
    height,
    boxSizing: 'border-box',
    flexShrink: 0,
    background: selected ? (docked ? 'var(--lk-bg-3)' : 'var(--lk-bg)') : 'transparent',
    border: 0,
    borderRadius: docked ? 6 : '8px 8px 0 0',
    color: selected ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
    fontSize: docked ? 11 : 11.5,
    fontWeight: selected ? 600 : 400,
    fontFamily: monospace ? 'var(--lk-ff-mono)' : undefined,
    cursor: 'pointer',
    userSelect: 'none',
    outline: 'none',
    overflow: 'hidden',
  };
}
