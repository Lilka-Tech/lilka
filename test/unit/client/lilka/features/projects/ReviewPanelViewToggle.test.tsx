import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ReviewPanelViewToggle } from '@/client/lilka/features/projects/views/ReviewPanelViewToggle';
import { WorkPanelTabBarPortal, WorkPanelTopTabBar } from '@/client/lilka/features/projects/views/WorkPanelTabBarPortal';
import {
  auxiliaryViewSupportsDockedTabs,
  type ReviewAuxiliaryView,
  WorkPanelTabsHostProvider,
} from '@/client/lilka/features/projects/views/workPanelTabsHostContext';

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
  it('renders a horizontal toolbar in fixed order without shifting the active view out of the right group when split', async () => {
    const selected: ReviewAuxiliaryView[] = [];
    await act(async () =>
      root.render(
        <ReviewPanelViewToggle view="files" showConversationsOption showTasksOption showChangesOption onViewChange={(view) => selected.push(view)} split />,
      ),
    );
    const toolbar = container.querySelector('.lk-work-aux-nav');
    expect(toolbar?.getAttribute('aria-orientation')).toBe('horizontal');
    expect(container.querySelector('.lk-work-aux-more')).toBeNull();
    const groups = [...container.querySelectorAll('.lk-work-aux-group')];
    expect(groups).toHaveLength(1);
    expect([...groups[0]!.querySelectorAll('.lk-work-aux-segment')].map((segment) => segment.getAttribute('data-view'))).toEqual([
      'conversations',
      'tasks',
      'files',
      'changes',
      'terminal',
      'browser',
    ]);
    expect(groups[0]!.querySelector('[data-view="files"]')?.getAttribute('data-active')).toBe('true');
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Terminal"]')?.click());
    expect(selected).toEqual(['terminal']);
    expect(auxiliaryViewSupportsDockedTabs('tasks')).toBe(true);
    expect(auxiliaryViewSupportsDockedTabs('changes')).toBe(false);
  });
  it('marks tasks active and lets files return to the explorer root', async () => {
    const selected: ReviewAuxiliaryView[] = [];
    let resets = 0;
    await act(async () =>
      root.render(<ReviewPanelViewToggle view="tasks" onViewChange={(view) => selected.push(view)} onNavigateToFilesRoot={() => resets++} />),
    );
    expect(container.querySelector('[aria-label="Line tasks"]')?.getAttribute('aria-pressed')).toBe('true');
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
    expect(container.querySelector('[aria-label="Line tasks"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Changes"]')).toBeNull();
    expect(container.querySelector('[aria-label="Side chats"]')).toBeNull();
  });
  it('does not expose the conversations segment unless opted in', async () => {
    await act(async () => root.render(<ReviewPanelViewToggle view="files" onViewChange={() => {}} />));
    expect(container.querySelector('[aria-label="Threads"]')).toBeNull();
    const toolbar = container.querySelector('.lk-work-aux-nav');
    expect(toolbar?.getAttribute('aria-label')).toBe('Side panel view');
  });
  it('prepends a conversations segment (first) that selects the conversations view', async () => {
    const selected: ReviewAuxiliaryView[] = [];
    await act(async () => root.render(<ReviewPanelViewToggle view="conversations" showConversationsOption onViewChange={(view) => selected.push(view)} />));
    const buttons = [...container.querySelectorAll<HTMLButtonElement>('.lk-work-aux-nav button')];
    // Conversations is the FIRST segment, before Files.
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual(['Threads', 'Files', 'Changes', 'Terminal', 'Browser']);
    const conversations = container.querySelector<HTMLButtonElement>('[aria-label="Threads"]');
    expect(conversations?.getAttribute('aria-pressed')).toBe('true');
    // Already active: clicking is a no-op (no redundant view change).
    await act(async () => conversations?.click());
    expect(selected).toEqual([]);
    // From another view, the segment selects 'conversations'.
    await act(async () => root.render(<ReviewPanelViewToggle view="files" showConversationsOption onViewChange={(view) => selected.push(view)} />));
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Threads"]')?.click());
    expect(selected).toEqual(['conversations']);
    expect(auxiliaryViewSupportsDockedTabs('conversations')).toBe(false);
  });
  it('hosts browser-style tabs in the dedicated top bar and shows the section title for non-tabbed views', async () => {
    await act(async () =>
      root.render(
        <WorkPanelTabsHostProvider>
          <WorkPanelTopTabBar view="browser" title="Browser" ariaLabel="Side panel view" />
          <WorkPanelTabBarPortal dockView="browser" dockActive ariaLabel="Browser tabs">
            <div role="tab" aria-selected="true" tabIndex={0}>
              localhost
            </div>
          </WorkPanelTabBarPortal>
        </WorkPanelTabsHostProvider>,
      ),
    );
    const band = container.querySelector('.lk-worktree-bar-band');
    expect(band?.getAttribute('data-has-tabs')).toBe('true');
    expect(band?.querySelector('[role="tablist"]')?.getAttribute('aria-label')).toBe('Browser tabs');
    expect([...(band?.querySelectorAll('[role="tablist"] [role="tab"]') ?? [])].map((tab) => tab.textContent)).toEqual(['localhost']);
    expect(band?.querySelector('.lk-worktree-bar-band__title')).toBeNull();

    await act(async () =>
      root.render(
        <WorkPanelTabsHostProvider>
          <WorkPanelTopTabBar view="conversations" title="Conversations" ariaLabel="Side panel view" />
        </WorkPanelTabsHostProvider>,
      ),
    );
    expect(band?.getAttribute('data-has-tabs')).toBe('false');
    expect(band?.querySelector('.lk-worktree-bar-band__title')?.textContent).toBe('Conversations');
  });

  it('omits duplicate pinned tabs when docked inside the split top bar (preventing two-level Browser globe tabs)', async () => {
    await act(async () =>
      root.render(
        <WorkPanelTabsHostProvider>
          <WorkPanelTopTabBar
            view="browser"
            ariaLabel="Side panel view"
            navigation={(middle) => (
              <ReviewPanelViewToggle view="browser" showConversationsOption showTasksOption showChangesOption onViewChange={() => {}} split middle={middle} />
            )}
          />
          <WorkPanelTabBarPortal
            dockView="browser"
            dockActive
            ariaLabel="Browser tabs"
            pinnedTab={
              <div role="tab" data-browser-home-tab="true" aria-selected="false" tabIndex={0}>
                Home
              </div>
            }
          >
            <div role="tab" aria-selected="true" tabIndex={0}>
              localhost
            </div>
          </WorkPanelTabBarPortal>
        </WorkPanelTabsHostProvider>,
      ),
    );
    expect(container.querySelector('[data-browser-home-tab="true"]')).toBeNull();
    expect(container.querySelector('.lk-work-aux-group [data-view="browser"]')?.getAttribute('data-active')).toBe('true');
  });
});
