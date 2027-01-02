import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { ConsoleCatalogGrid } from '@/client/lilka/features/console/components/ConsoleCatalogGrid';

function setupDom() {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  return window;
}

const sections = [
  {
    title: 'OpenCode (2)',
    items: [
      { id: 'a', name: 'big-pickle' },
      { id: 'b', name: 'claude-fable-5' },
    ],
  },
  { title: 'OpenAI (1)', items: [{ id: 'c', name: 'gpt-x' }] },
];

it('collapses and expands a provider section independently via its header toggle', async () => {
  const window = setupDom();
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<ConsoleCatalogGrid sections={sections} />));

    // Both providers start expanded: all cards visible.
    expect(container.querySelector('[aria-label="big-pickle"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="gpt-x"]')).not.toBeNull();

    // The OpenCode header is a toggle button, expanded by default.
    const openCodeToggle = [...container.querySelectorAll('button[aria-expanded]')].find((button) =>
      button.textContent?.includes('OpenCode'),
    ) as HTMLButtonElement;
    expect(openCodeToggle.getAttribute('aria-expanded')).toBe('true');

    // Collapsing OpenCode hides only its cards; the other provider stays visible.
    await act(async () => openCodeToggle.click());
    expect(openCodeToggle.getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector('[aria-label="big-pickle"]')).toBeNull();
    expect(container.querySelector('[aria-label="claude-fable-5"]')).toBeNull();
    expect(container.querySelector('[aria-label="gpt-x"]')).not.toBeNull();

    // Expanding again restores the cards.
    await act(async () => openCodeToggle.click());
    expect(openCodeToggle.getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('[aria-label="big-pickle"]')).not.toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});

it('keeps sections expanded while a search term is active so matches are never hidden', async () => {
  const window = setupDom();
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<ConsoleCatalogGrid sections={sections} searchValue="pickle" onSearchChange={() => {}} />));
    // While searching, headers are plain (non-toggle) so a stale collapsed state cannot hide results.
    const toggles = [...container.querySelectorAll('button[aria-expanded]')];
    expect(toggles).toHaveLength(0);
    expect(container.querySelector('[aria-label="big-pickle"]')).not.toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});

it('renders catalog name and wide badges in separate tabular row containers', async () => {
  const window = setupDom();
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <ConsoleCatalogGrid
          items={[
            {
              id: 'local-provider',
              name: 'laya-local',
              badges: (
                <>
                  <span>custom</span>
                  <span>cost disconnected</span>
                </>
              ),
            },
          ]}
        />,
      ),
    );

    const row = container.querySelector('article[aria-label="laya-local"]') as HTMLElement;
    const title = container.querySelector('[title="laya-local"]') as HTMLElement;
    expect(title.textContent).toBe('laya-local');
    expect(row.contains(title)).toBe(true);
    const identityCol = title.parentElement as HTMLElement;
    expect(identityCol.textContent).toBe('laya-local');
    expect(identityCol.contains(container.querySelector('span')?.nextElementSibling ?? null)).toBe(false);
    const spans = [...row.querySelectorAll('span')].map((el) => el.textContent);
    expect(spans).toContain('custom');
    expect(spans).toContain('cost disconnected');
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});

it('paginates sections beyond 24 items and shows all matches while searching', async () => {
  const window = setupDom();
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const largeSection = [
    {
      title: 'Tools (30)',
      items: Array.from({ length: 30 }, (_, index) => ({
        id: `tool-${index}`,
        name: `tool-${String(index).padStart(2, '0')}`,
      })),
    },
  ];
  try {
    await act(async () => root.render(<ConsoleCatalogGrid sections={largeSection} />));
    expect(container.querySelectorAll('article')).toHaveLength(24);
    const showAllBtn = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Show all 30')) as HTMLButtonElement;
    expect(showAllBtn).toBeDefined();

    await act(async () => showAllBtn.click());
    expect(container.querySelectorAll('article')).toHaveLength(30);

    await act(async () => showAllBtn.click());
    expect(container.querySelectorAll('article')).toHaveLength(24);

    await act(async () => root.render(<ConsoleCatalogGrid sections={largeSection} searchValue="tool-" onSearchChange={() => {}} />));
    expect(container.querySelectorAll('article')).toHaveLength(30);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});
