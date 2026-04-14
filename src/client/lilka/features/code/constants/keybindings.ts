export interface Keybinding {
  key: string;
  action: string;
  label: string;
}

export const DEFAULT_KEYBINDINGS: Keybinding[] = [
  { key: 'ctrl+b', action: 'toggleLeftSidebar', label: 'Toggle Left Sidebar' },
  { key: 'ctrl+`', action: 'toggleTerminal', label: 'Toggle Terminal' },
  { key: 'ctrl+j', action: 'toggleBottomPanel', label: 'Toggle Bottom Panel' },
  { key: 'ctrl+shift+e', action: 'focusFileExplorer', label: 'Focus File Explorer' },
  { key: 'ctrl+shift+f', action: 'focusSearch', label: 'Project Search' },
  { key: 'ctrl+p', action: 'quickOpen', label: 'Quick File Open' },
  { key: 'ctrl+w', action: 'closeActiveTab', label: 'Close Active Tab' },
  { key: 'ctrl+tab', action: 'nextTab', label: 'Next Tab' },
  { key: 'ctrl+shift+tab', action: 'prevTab', label: 'Previous Tab' },
  { key: 'ctrl+l', action: 'focusChat', label: 'Focus Chat Input' },
  { key: 'ctrl+s', action: 'saveFile', label: 'Save File' },
];
