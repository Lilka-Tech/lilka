import { describe, expect, it } from 'bun:test';
import { resolveEditorShortcutAction } from '@/client/lilka/features/code/hooks/useEditorTabs';

const shortcut = (overrides: Partial<Parameters<typeof resolveEditorShortcutAction>[0]> = {}) => ({
  key: 's',
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...overrides,
});

const state = (overrides: Partial<Parameters<typeof resolveEditorShortcutAction>[1]> = {}) => ({
  closeAllChordPending: false,
  hasActiveTab: true,
  hasOpenTabs: true,
  isMac: false,
  ...overrides,
});

describe('resolveEditorShortcutAction', () => {
  it('maps primary+S to active-file save', () => {
    expect(resolveEditorShortcutAction(shortcut({ key: 's', ctrlKey: true }), state())).toBe('saveActiveFile');
    expect(resolveEditorShortcutAction(shortcut({ key: 's', metaKey: true }), state({ isMac: true }))).toBe('saveActiveFile');
  });

  it('maps primary+W to tab close only when an internal tab exists', () => {
    expect(resolveEditorShortcutAction(shortcut({ key: 'w', ctrlKey: true }), state())).toBe('closeActiveTab');
    expect(resolveEditorShortcutAction(shortcut({ key: 'w', ctrlKey: true }), state({ hasActiveTab: false }))).toBe('closeActiveTab');
    expect(resolveEditorShortcutAction(shortcut({ key: 'w', ctrlKey: true }), state({ hasActiveTab: false, hasOpenTabs: false }))).toBeNull();
  });

  it('maps primary+K then primary+W to close all tabs', () => {
    expect(resolveEditorShortcutAction(shortcut({ key: 'k', ctrlKey: true }), state())).toBe('primeCloseAllTabsChord');
    expect(resolveEditorShortcutAction(shortcut({ key: 'w', ctrlKey: true }), state({ closeAllChordPending: true }))).toBe('closeAllTabs');
  });

  it('ignores non-primary and modified shortcuts', () => {
    expect(resolveEditorShortcutAction(shortcut({ key: 's', metaKey: true }), state())).toBeNull();
    expect(resolveEditorShortcutAction(shortcut({ key: 's', ctrlKey: true, shiftKey: true }), state())).toBeNull();
    expect(resolveEditorShortcutAction(shortcut({ key: 'w', ctrlKey: true, altKey: true }), state())).toBeNull();
  });
});
