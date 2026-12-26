import type { CSSProperties } from 'react';
import { EDITOR_TAB_WIDTH } from './editorTabMetrics';

export const EDITOR_TAB_HEIGHT = 33;

export const editorTabsBarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'flex-end',
  minWidth: 0,
  height: 40,
  minHeight: 40,
  maxHeight: 40,
  flexShrink: 0,
  padding: '6px 6px 0',
  boxSizing: 'border-box',
  background: 'var(--lk-bg-2)',
  borderBottom: '1px solid var(--lk-border)',
  overflow: 'visible',
};

/** Browser-style tab strip docked in the 40px top band of the work side panel. */
export const editorTabsBarDockedStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'flex-end',
  minWidth: 0,
  width: '100%',
  height: '100%',
  flex: 1,
  padding: '6px 2px 0 0',
  boxSizing: 'border-box',
  background: 'transparent',
  borderBottom: 0,
  overflow: 'hidden',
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
  height: EDITOR_TAB_HEIGHT + 1,
  marginBottom: -1,
};

export const editorTabsScrollDockedStyle: CSSProperties = {
  ...editorTabsScrollStyle,
};

export const editorTabAddButtonStyle: CSSProperties = {
  display: 'grid',
  placeItems: 'center',
  alignSelf: 'flex-end',
  width: 26,
  minWidth: 26,
  height: 26,
  marginLeft: 3,
  marginBottom: 4,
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
};

export function editorTabsScrollStyleFor(docked: boolean): CSSProperties {
  return docked ? editorTabsScrollDockedStyle : editorTabsScrollStyle;
}

export function editorTabAddButtonStyleFor(docked: boolean): CSSProperties {
  return docked ? editorTabAddButtonDockedStyle : editorTabAddButtonStyle;
}

export function editorTabStyle(selected: boolean, monospace = false, _docked = false): CSSProperties {
  return {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    padding: '0 10px',
    flex: `1 1 ${EDITOR_TAB_WIDTH}px`,
    minWidth: 88,
    maxWidth: 196,
    height: selected ? EDITOR_TAB_HEIGHT + 1 : EDITOR_TAB_HEIGHT,
    marginBottom: selected ? 0 : 1,
    boxSizing: 'border-box',
    background: selected ? 'var(--lk-bg)' : 'transparent',
    borderTop: selected ? '1px solid color-mix(in oklab, var(--lk-border) 82%, transparent)' : '1px solid transparent',
    borderLeft: selected ? '1px solid color-mix(in oklab, var(--lk-border) 82%, transparent)' : '1px solid transparent',
    borderRight: selected ? '1px solid color-mix(in oklab, var(--lk-border) 82%, transparent)' : '1px solid transparent',
    borderBottom: 0,
    borderRadius: '8px 8px 0 0',
    position: 'relative',
    zIndex: selected ? 2 : 0,
    color: selected ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
    fontSize: 11,
    fontWeight: selected ? 500 : 400,
    fontFamily: monospace ? 'var(--lk-ff-mono)' : undefined,
    cursor: 'pointer',
    userSelect: 'none',
    overflow: 'hidden',
    flexShrink: 1,
  };
}

/** Compact 38px icon-only pinned leading tab shared by Files, Terminal, Browser, and single-surface views. */
export function editorPinnedTabStyle(selected: boolean, docked = false): CSSProperties {
  return {
    ...editorTabStyle(selected, false, docked),
    justifyContent: 'center',
    flex: '0 0 38px',
    flexShrink: 0,
    width: 38,
    minWidth: 38,
    maxWidth: 38,
    padding: 0,
    marginRight: 2,
    marginBottom: selected ? -1 : 0,
  };
}
