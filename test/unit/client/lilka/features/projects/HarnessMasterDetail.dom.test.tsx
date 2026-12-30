import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';

const mountedRoots: Array<{ root: Root; host: HTMLElement }> = [];
let happyWindow: Window | null = null;

beforeEach(() => {
  happyWindow = new Window();
  Object.assign(globalThis, {
    window: happyWindow,
    document: happyWindow.document,
    navigator: happyWindow.navigator,
    HTMLElement: happyWindow.HTMLElement,
    Node: happyWindow.Node,
    SVGElement: happyWindow.SVGElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
});

afterEach(async () => {
  for (const { root, host } of mountedRoots.splice(0)) {
    await act(async () => root.unmount());
    host.remove();
  }
  happyWindow?.happyDOM.abort();
  happyWindow = null;
});

describe('HarnessMasterDetail Settings-aligned editorial layout', () => {
  it('renders the catalog panel when nothing is selected and switches to the focused editor with back button and quick switcher', async () => {
    const [{ createRoot }, { HarnessMasterDetail }] = await Promise.all([
      import('react-dom/client'),
      import('@/client/lilka/features/projects/harness/components/HarnessMasterDetail'),
    ]);

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    mountedRoots.push({ root, host });

    await act(async () =>
      root.render(
        createElement(HarnessMasterDetail, {
          listTitle: 'Lines',
          count: 2,
          search: '',
          onSearchChange: () => {},
          listContent: createElement('div', null, 'Line Catalog Rows'),
          detailContent: createElement('div', null, 'Line Editor Body'),
          hasSelection: false,
        }),
      ),
    );

    expect(host.querySelector('[data-harness-view="catalog"]')).not.toBeNull();
    expect(host.textContent).toContain('Line Catalog Rows');
    expect(host.textContent).not.toContain('Line Editor Body');

    let cleared = false;
    let switchedTo = '';
    await act(async () =>
      root.render(
        createElement(HarnessMasterDetail, {
          listTitle: 'Lines',
          count: 2,
          listContent: createElement('div', null, 'Line Catalog Rows'),
          detailContent: createElement('div', null, 'Line Editor Body'),
          hasSelection: true,
          selectedId: 'line-1',
          onClearSelection: () => {
            cleared = true;
          },
          switcherOptions: [
            { id: 'line-1', label: 'Feature Delivery Line' },
            { id: 'line-2', label: 'Security & QA Sub-Line' },
          ],
          onSwitchSelection: (id) => {
            switchedTo = id;
          },
        }),
      ),
    );

    expect(host.querySelector('[data-harness-view="editor"]')).not.toBeNull();
    expect(host.textContent).toContain('Line Editor Body');
    expect(host.textContent).not.toContain('Line Catalog Rows');

    const backButton = host.querySelector('button');
    expect(backButton?.textContent).toContain('Lines');
    await act(async () => {
      backButton?.click();
    });
    expect(cleared).toBe(true);

    const select = host.querySelector('select') as HTMLSelectElement | null;
    expect(select).not.toBeNull();
    expect(select?.options.length).toBe(2);
    if (select) {
      await act(async () => {
        select.value = 'line-2';
        select.dispatchEvent(new happyWindow!.Event('change', { bubbles: true }));
      });
    }
    expect(switchedTo).toBe('line-2');
  });

  it('collapses HarnessContentShell PageHeader into the compact top bar when editing and restores it when returning to catalog', async () => {
    const [{ createRoot }, { HarnessContentShell }, { HarnessMasterDetail }] = await Promise.all([
      import('react-dom/client'),
      import('@/client/lilka/features/projects/harness/HarnessContentShell'),
      import('@/client/lilka/features/projects/harness/components/HarnessMasterDetail'),
    ]);

    const section = {
      id: 'lines',
      label: 'Lines',
      icon: 'Agency',
      category: 'resources' as const,
      path: 'resources/lines',
      sourcePath: '.agents/lines/',
      group: 'orchestration' as const,
    };

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    mountedRoots.push({ root, host });

    let cleared = false;
    const renderShell = (hasSelection: boolean) =>
      createElement(
        HarnessContentShell,
        {
          section,
          category: 'resources',
          description: 'Project lines',
        },
        createElement(HarnessMasterDetail, {
          listTitle: 'Lines',
          count: 2,
          headerActions: createElement('button', { type: 'button', 'data-action': 'new' }, '+ New'),
          search: '',
          onSearchChange: () => {},
          listContent: createElement('div', null, 'Line Catalog Rows'),
          detailContent: createElement('div', null, 'Line Editor Body'),
          hasSelection,
          selectedId: hasSelection ? 'line-1' : null,
          onClearSelection: () => {
            cleared = true;
          },
          switcherOptions: [
            { id: 'line-1', label: 'Feature Delivery Line' },
            { id: 'line-2', label: 'Security & QA Sub-Line' },
          ],
          onSwitchSelection: () => {},
        }),
      );

    await act(async () => root.render(renderShell(false)));
    expect(host.querySelector('header')).not.toBeNull();
    expect(host.querySelector('[data-harness-compact-bar="true"]')).toBeNull();
    expect(host.querySelector('[data-harness-view="catalog"]')).not.toBeNull();

    await act(async () => root.render(renderShell(true)));
    expect(host.querySelector('header')).toBeNull();
    const compactBar = host.querySelector('[data-harness-compact-bar="true"]');
    expect(compactBar).not.toBeNull();
    expect(compactBar?.textContent).toContain('Lines');
    expect(compactBar?.querySelector('select')).not.toBeNull();
    expect(compactBar?.querySelector('[data-harness-scope-pill="true"]')?.textContent).toContain('.agents/lines/');
    expect(compactBar?.querySelector('[data-action="new"]')).not.toBeNull();
    expect(host.querySelector('[data-harness-view="editor"]')).not.toBeNull();
    expect(host.textContent).toContain('Line Editor Body');

    const backButton = [...(compactBar?.querySelectorAll('button') ?? [])].find((btn) => btn.textContent?.includes('Lines'));
    expect(backButton).toBeDefined();
    await act(async () => {
      backButton?.click();
    });
    expect(cleared).toBe(true);

    await act(async () => root.render(renderShell(false)));
    expect(host.querySelector('header')).not.toBeNull();
    expect(host.querySelector('[data-harness-compact-bar="true"]')).toBeNull();
    expect(host.querySelector('[data-harness-view="catalog"]')).not.toBeNull();
  });
});
