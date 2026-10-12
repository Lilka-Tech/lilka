import { describe, expect, test } from 'bun:test';
import { CHANGES_PANEL_MAX_VIEWPORT_RATIO, CHANGES_PANEL_MIN_WIDTH, clampChangesPanelWidth } from '@/client/lilka/features/projects/views/workPanelSizing';

describe('clampChangesPanelWidth', () => {
  test('caps width at 90% of the viewport', () => {
    const viewport = 1000;
    const max = Math.floor(viewport * CHANGES_PANEL_MAX_VIEWPORT_RATIO);
    expect(max).toBe(900);
    expect(clampChangesPanelWidth(950, viewport)).toBe(900);
    expect(clampChangesPanelWidth(500, viewport)).toBe(500);
    expect(clampChangesPanelWidth(CHANGES_PANEL_MIN_WIDTH, viewport)).toBe(CHANGES_PANEL_MIN_WIDTH);
  });
});
