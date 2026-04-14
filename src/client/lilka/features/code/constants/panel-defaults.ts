export const PANEL_DEFAULTS = {
  activityBar: { width: 48 },
  leftSidebar: { width: 220, minWidth: 150, maxWidth: 500, visible: true },
  rightSidebar: { width: 320, minWidth: 250, maxWidth: 600, visible: true },
  bottomPanel: { height: 160, minHeight: 100, maxHeight: 500, visible: true },
  statusBar: { height: 24 },
} as const;
