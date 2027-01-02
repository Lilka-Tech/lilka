const CHANGES_PANEL_DEFAULT_WIDTH = 340;
const CHANGES_PANEL_MIN_WIDTH = 280;
const CONVERSATION_COLUMN_MIN_WIDTH = 360;
const CHANGES_PANEL_MAX_VIEWPORT_RATIO = 0.68;

export function getChangesPanelMaxWidth(viewportWidth = 1024): number {
  const ratioMax = Math.floor(viewportWidth * CHANGES_PANEL_MAX_VIEWPORT_RATIO);
  const conversationGuardedMax = viewportWidth - CONVERSATION_COLUMN_MIN_WIDTH;
  return Math.max(CHANGES_PANEL_MIN_WIDTH, Math.min(ratioMax, conversationGuardedMax));
}

export function clampChangesPanelWidth(value: number, viewportWidth = 1024): number {
  const maxWidth = getChangesPanelMaxWidth(viewportWidth);
  return Math.min(maxWidth, Math.max(CHANGES_PANEL_MIN_WIDTH, Math.round(value)));
}

export { CHANGES_PANEL_DEFAULT_WIDTH, CHANGES_PANEL_MAX_VIEWPORT_RATIO, CHANGES_PANEL_MIN_WIDTH, CONVERSATION_COLUMN_MIN_WIDTH };
