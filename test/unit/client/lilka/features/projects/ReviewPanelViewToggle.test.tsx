import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ReviewPanelViewToggle } from '@/client/lilka/features/projects/views/ReviewPanelViewToggle';
import { auxiliaryViewSupportsDockedTabs, type ReviewAuxiliaryView } from '@/client/lilka/features/projects/views/workPanelTabsHostContext';

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    SVGElement: browser.SVGElement,
    Node: browser.Node,
    Event: browser.Event,
    MouseEvent: browser.MouseEvent,
    navigator: browser.navigator,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('work right-panel navigation', () => {
  it('lists agency tasks next to subagents and selects the task list', async () => {
    const selected: ReviewAuxiliaryView[] = [];
    await act(async () => root.render(<ReviewPanelViewToggle view="files" onViewChange={(view) => selected.push(view)} showSideChatsOption />));
    const buttons = [...container.querySelectorAll<HTMLButtonElement>('button')];
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Files',
      'Changes',
      'Terminal',
      'Side chats',
      'Agency tasks',
      'Subagents',
      'Browser',
    ]);
    const tasks = buttons.find((button) => button.getAttribute('aria-label') === 'Agency tasks');
    await act(async () => tasks?.click());
    expect(selected).toEqual(['tasks']);
    expect(auxiliaryViewSupportsDockedTabs('tasks')).toBe(false);
  });
  it('marks tasks active and lets files return to the explorer root', async () => {
    const selected: ReviewAuxiliaryView[] = [];
    let resets = 0;
    await act(async () =>
      root.render(<ReviewPanelViewToggle view="tasks" onViewChange={(view) => selected.push(view)} onNavigateToFilesRoot={() => resets++} />),
    );
    expect(container.querySelector('[aria-label="Agency tasks"]')?.getAttribute('aria-pressed')).toBe('true');
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Files"]')?.click());
    expect(selected).toEqual(['files']);
    expect(resets).toBe(0);
    await act(async () =>
      root.render(<ReviewPanelViewToggle view="files" onViewChange={(view) => selected.push(view)} onNavigateToFilesRoot={() => resets++} />),
    );
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Files"]')?.click());
    expect(resets).toBe(1);
  });
  it('keeps tasks available without a repository or a persisted thread', async () => {
    await act(async () => root.render(<ReviewPanelViewToggle view="tasks" onViewChange={() => {}} showChangesOption={false} />));
    expect(container.querySelector('[aria-label="Agency tasks"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Changes"]')).toBeNull();
    expect(container.querySelector('[aria-label="Side chats"]')).toBeNull();
  });
});
