const CHANGES_PANEL_MIN_WIDTH = 280;
const CHANGES_PANEL_MAX_VIEWPORT_RATIO = 0.7;

export function clampChangesPanelWidth(value: number, viewportWidth = 1024): number {
  const maxWidth = Math.max(CHANGES_PANEL_MIN_WIDTH, Math.floor(viewportWidth * CHANGES_PANEL_MAX_VIEWPORT_RATIO));
  return Math.min(maxWidth, Math.max(CHANGES_PANEL_MIN_WIDTH, Math.round(value)));
}

export { CHANGES_PANEL_MIN_WIDTH, CHANGES_PANEL_MAX_VIEWPORT_RATIO };
