import { createContext, useContext } from 'react';

export interface HarnessEditorChromeContextValue {
  enterFocusedEditor: () => void;
  leaveFocusedEditor: () => void;
  compactBarSlot: HTMLDivElement | null;
  scopeLabel: string;
  sourcePath?: string;
}

export const HarnessEditorChromeContext = createContext<HarnessEditorChromeContextValue | null>(null);

export function useHarnessEditorChrome(): HarnessEditorChromeContextValue | null {
  return useContext(HarnessEditorChromeContext);
}
