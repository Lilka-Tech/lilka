import { describe, expect, test } from 'bun:test';
import {
  CHANGES_PANEL_DEFAULT_WIDTH,
  CHANGES_PANEL_MAX_VIEWPORT_RATIO,
  CHANGES_PANEL_MIN_WIDTH,
  CONVERSATION_COLUMN_MIN_WIDTH,
  clampChangesPanelWidth,
  getChangesPanelMaxWidth,
} from '@/client/lilka/features/projects/views/workPanelSizing';

describe('clampChangesPanelWidth', () => {
  test('caps width to protect the conversation column and viewport ratio', () => {
    const viewport = 1000;
    const expectedMax = Math.min(Math.floor(viewport * CHANGES_PANEL_MAX_VIEWPORT_RATIO), viewport - CONVERSATION_COLUMN_MIN_WIDTH);
    expect(getChangesPanelMaxWidth(viewport)).toBe(expectedMax);
    expect(clampChangesPanelWidth(950, viewport)).toBe(expectedMax);
    expect(clampChangesPanelWidth(500, viewport)).toBe(500);
    expect(clampChangesPanelWidth(120, viewport)).toBe(CHANGES_PANEL_MIN_WIDTH);
    expect(clampChangesPanelWidth(CHANGES_PANEL_MIN_WIDTH, viewport)).toBe(CHANGES_PANEL_MIN_WIDTH);
    expect(CHANGES_PANEL_DEFAULT_WIDTH).toBe(340);
  });
});
