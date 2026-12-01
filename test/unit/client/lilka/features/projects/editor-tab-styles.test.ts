import { describe, expect, it } from 'bun:test';
import {
  EDITOR_TAB_HEIGHT,
  editorTabAddButtonStyle,
  editorTabStyle,
  editorTabsBarStyle,
} from '@/client/lilka/features/code/components/organisms/CodeEditorArea/editorTabStyles';

describe('shared editor tab chrome', () => {
  it('uses one height and a color-only active treatment without separator lines', () => {
    const active = editorTabStyle(true);
    const inactive = editorTabStyle(false);

    expect(EDITOR_TAB_HEIGHT).toBe(33);
    expect(active.height).toBe(EDITOR_TAB_HEIGHT + 1);
    expect(inactive.height).toBe(EDITOR_TAB_HEIGHT);
    expect(active.borderBottom).toBe(0);
    expect(inactive.borderBottom).toBe(0);
    expect(active.background).toBe('var(--lk-bg)');
    expect(inactive.background).toBe('transparent');
    expect(active.borderRadius).toBe('8px 8px 0 0');
    expect(editorTabsBarStyle.height).toBe(40);
    expect(editorTabsBarStyle.minHeight).toBe(40);
    expect(editorTabsBarStyle.maxHeight).toBe(40);
    expect(editorTabsBarStyle.flexShrink).toBe(0);
    expect(editorTabAddButtonStyle.width).toBe(26);
    expect(editorTabAddButtonStyle.height).toBe(26);
    expect(editorTabAddButtonStyle.padding).toBe(0);
  });
});
