import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { WorkBrowserFavoritesDropdown } from '@/client/lilka/features/projects/views/browser/WorkBrowserFavoritesDropdown';
import {
  createWorkBrowserBookmark,
  createWorkBrowserFolder,
  readWorkBrowserFavorites,
} from '@/client/lilka/features/projects/views/browser/workBrowserFavoritesStorage';
import { t as uiText } from '@/client/lilka/i18n';

describe('compact browser favorites', () => {
  let browser: Window;
  let container: HTMLDivElement;
  let root: Root;
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    localStorage: globalThis.localStorage,
  };
  const onNavigate = mock((_url: string) => {});
  const onClose = mock(() => {});
  const onSnapshotChange = mock(() => {});

  beforeEach(() => {
    browser = new Window({ url: 'http://localhost/' });
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      localStorage: browser.localStorage,
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    onNavigate.mockClear();
    onClose.mockClear();
    onSnapshotChange.mockClear();
  });
  afterEach(() => {
    act(() => root.unmount());
    browser.close();
    Object.assign(globalThis, previous);
  });

  async function render(projectId = 'project-a', currentUrl: string | null = 'https://current.example/page') {
    await act(async () =>
      root.render(
        <WorkBrowserFavoritesDropdown
          projectId={projectId}
          open
          currentUrl={currentUrl}
          currentTitle="Current page"
          onClose={onClose}
          onNavigate={onNavigate}
          onSnapshotChange={onSnapshotChange}
        />,
      ),
    );
  }
  async function click(label: string) {
    const button = [...container.querySelectorAll('button')].find((node) => node.textContent?.trim() === label);
    expect(button).toBeDefined();
    await act(async () => button?.click());
  }

  it('shows single-line favorites and preserves navigation inside saved folders', async () => {
    createWorkBrowserBookmark('project-a', 'Dashboard', 'https://dashboard.example/');
    const folder = createWorkBrowserFolder('project-a', 'Tools');
    createWorkBrowserBookmark('project-a', 'Logs', 'https://logs.example/', folder?.id);
    await render();
    expect(container.querySelectorAll('input, form')).toHaveLength(0);
    expect(container.querySelector('[aria-label="Remove favorite"]')).toBeNull();
    expect(container.querySelector('img')?.getAttribute('alt')).toBe('');
    expect(container.textContent).not.toContain('https://dashboard.example');
    await click('Tools');
    await click('Logs');
    expect(onNavigate).toHaveBeenCalledWith('https://logs.example/');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(readWorkBrowserFavorites('project-a').roots).toHaveLength(2);
  });

  it('adds the current page without a form and keeps other projects unchanged', async () => {
    createWorkBrowserBookmark('project-b', 'Other project', 'https://other.example/');
    await render();
    await click(uiText('projects.work.browser.add.bookmark.a8c30a'));
    expect(readWorkBrowserFavorites('project-a').roots).toMatchObject([{ title: 'Current page', url: 'https://current.example/page' }]);
    expect(readWorkBrowserFavorites('project-b').roots).toMatchObject([{ title: 'Other project' }]);
    expect(onClose).toHaveBeenCalledTimes(1);
    await render('project-b');
    expect(container.textContent).toContain('Other project');
    expect(container.textContent).not.toContain('Current page');
  });

  it('sets the project home and disables mutations without a current page', async () => {
    await render();
    await click(uiText('projects.work.browser.set.home.a8c316'));
    expect(readWorkBrowserFavorites('project-a').homeUrl).toBe('https://current.example/page');
    expect(readWorkBrowserFavorites('project-b').homeUrl).toBeNull();
    await render('project-a', null);
    const buttons = [...container.querySelectorAll('button')];
    expect(buttons).toHaveLength(2);
    expect(buttons.every((button) => button.disabled)).toBe(true);
  });
});
