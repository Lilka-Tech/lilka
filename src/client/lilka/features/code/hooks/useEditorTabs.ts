import { useEditor } from '../contexts/EditorContext';

export type EditorShortcutAction = 'saveActiveFile' | 'closeActiveTab' | 'primeCloseAllTabsChord' | 'closeAllTabs' | 'openTerminal';

interface EditorShortcutEvent {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  defaultPrevented?: boolean;
}

interface EditorShortcutState {
  closeAllChordPending: boolean;
  hasActiveTab: boolean;
  hasOpenTabs: boolean;
  isMac: boolean;
}

export function resolveEditorShortcutAction(event: EditorShortcutEvent, state: EditorShortcutState): EditorShortcutAction | null {
  if (event.defaultPrevented || event.altKey) return null;

  // Cmd+` (or Ctrl+` on Linux) — open/focus terminal. Allows shift for "always new".
  const terminalModifier = state.isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (terminalModifier && event.key === '`') return 'openTerminal';

  if (event.shiftKey) return null;
  const primaryModifier = state.isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (!primaryModifier) return null;

  const key = event.key.toLowerCase();
  if (state.closeAllChordPending && key === 'w' && state.hasOpenTabs) return 'closeAllTabs';
  if (key === 's' && state.hasActiveTab) return 'saveActiveFile';
  if (key === 'w' && state.hasOpenTabs) return 'closeActiveTab';
  if (key === 'k' && state.hasOpenTabs) return 'primeCloseAllTabsChord';

  return null;
}

export function isCodeEditorShortcutTargetBlocked(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest('.monaco-editor')) return false;
  return !!target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [aria-modal="true"]');
}

export function useEditorTabs() {
  const {
    openTabs,
    activeTabKey,
    openFiles,
    activeFilePath,
    openFile,
    openFileInBackground,
    closeFile,
    closeFiles,
    setActiveFile,
    markDirty,
    markChangedOnDisk,
    beginWrite,
    openTerminals,
    openTerminal,
    closeTerminal,
    closeAllTerminals,
    setActiveTab,
    openScratchDocument,
  } = useEditor();

  const closeOtherTabs = (keepPath: string) => {
    closeFiles(openFiles.filter((file) => file.path !== keepPath).map((file) => file.path));
  };

  const closeAllTabs = () => {
    closeFiles(openFiles.map((file) => file.path));
  };

  return {
    openTabs,
    activeTabKey,
    openFiles,
    activeFilePath,
    openFile,
    openFileInBackground,
    closeFile,
    closeFiles,
    setActiveFile,
    markDirty,
    markChangedOnDisk,
    beginWrite,
    closeOtherTabs,
    closeAllTabs,
    openTerminals,
    openTerminal,
    closeTerminal,
    closeAllTerminals,
    setActiveTab,
    openScratchDocument,
  };
}
