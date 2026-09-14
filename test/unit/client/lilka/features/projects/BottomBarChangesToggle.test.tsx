import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { WorkspaceChromeProvider } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { clampChangesPanelWidth } from '@/client/lilka/features/projects/views/workPanelSizing';
import { BottomBarRightToggles } from '@/client/lilka/layouts/AppBottomBar/bottomBarToggles';

let root: Root;
let container: HTMLDivElement;

describe('Work changes bottom-bar toggle', () => {
  beforeEach(() => {
    const browser = new Window();
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      localStorage: browser.localStorage,
      HTMLElement: browser.HTMLElement,
      Node: browser.Node,
      Event: browser.Event,
      MouseEvent: browser.MouseEvent,
      navigator: browser.navigator,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    localStorage.setItem('lilka:codeSidebarHidden', 'true');
    localStorage.setItem('lilka:codeSidebarTab', 'files');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('opens and closes Changes without leaving the Work chat/task surface', async () => {
    await act(async () =>
      root.render(
        <WorkspaceChromeProvider>
          <BottomBarRightToggles activeTab="work" hasGitRepositories />
        </WorkspaceChromeProvider>,
      ),
    );

    let toggle = container.querySelector<HTMLButtonElement>('button');
    expect(toggle?.getAttribute('aria-label')).toBe('Show files and terminals');
    expect(toggle?.getAttribute('aria-pressed')).toBe('false');
    expect(toggle?.querySelector('svg')).not.toBeNull();
    const closedIcon = toggle?.innerHTML;

    await act(async () => toggle?.click());
    toggle = container.querySelector<HTMLButtonElement>('button');
    expect(toggle?.getAttribute('aria-label')).toBe('Hide side panel');
    expect(toggle?.getAttribute('aria-pressed')).toBe('true');
    expect(toggle?.querySelector('svg')).not.toBeNull();
    expect(toggle?.innerHTML).not.toBe(closedIcon);

    await act(async () => toggle?.click());
    expect(container.querySelector('button')?.getAttribute('aria-label')).toBe('Show files and terminals');
  });

  it('still renders the side panel toggle when the project has no Git repository', async () => {
    await act(async () =>
      root.render(
        <WorkspaceChromeProvider>
          <BottomBarRightToggles activeTab="work" hasGitRepositories={false} />
        </WorkspaceChromeProvider>,
      ),
    );
    expect(container.querySelector('button')?.getAttribute('aria-label')).toBe('Show files and terminals');
  });

  it('does not render Changes for the default home project', async () => {
    await act(async () =>
      root.render(
        <WorkspaceChromeProvider>
          <BottomBarRightToggles activeTab="work" hasGitRepositories isHomeProject />
        </WorkspaceChromeProvider>,
      ),
    );
    const toggle = container.querySelector<HTMLButtonElement>('button');
    expect(toggle?.getAttribute('aria-label')).toBe('Show files and terminals');
    expect(toggle?.getAttribute('aria-pressed')).toBe('false');
  });

  it('opens and closes the home project files panel from the bottom bar', async () => {
    await act(async () =>
      root.render(
        <WorkspaceChromeProvider>
          <BottomBarRightToggles activeTab="work" isHomeProject />
        </WorkspaceChromeProvider>,
      ),
    );

    const toggle = container.querySelector<HTMLButtonElement>('button');
    expect(toggle?.getAttribute('aria-label')).toBe('Show files and terminals');

    await act(async () => toggle?.click());
    expect(container.querySelector('button')?.getAttribute('aria-label')).toBe('Hide side panel');
    expect(container.querySelector('button')?.getAttribute('aria-pressed')).toBe('true');

    await act(async () => container.querySelector<HTMLButtonElement>('button')?.click());
    expect(container.querySelector('button')?.getAttribute('aria-label')).toBe('Show files and terminals');
  });
});

describe('Work changes panel resizing', () => {
  it('keeps dragged widths inside the supported range', () => {
    expect(clampChangesPanelWidth(120, 1600)).toBe(280);
    expect(clampChangesPanelWidth(497.6, 1600)).toBe(498);
    expect(clampChangesPanelWidth(1500, 1600)).toBe(1120);
    expect(clampChangesPanelWidth(900, 1000)).toBe(700);
  });
});
