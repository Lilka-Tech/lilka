import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act, useState } from 'react';
import { ConsoleCatalogGrid } from '@/client/lilka/features/console/components/ConsoleCatalogGrid';

it('retains controlled search and selected card when the detail replaces the catalog', async () => {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  function App() {
    const [search, setSearch] = useState('Alpha');
    const [selected, setSelected] = useState<string | null>(null);
    const [detail, setDetail] = useState(false);
    return detail ? (
      <button type="button" onClick={() => setDetail(false)}>
        Back
      </button>
    ) : (
      <ConsoleCatalogGrid
        items={[
          { id: 'a', name: 'Alpha' },
          { id: 'b', name: 'Beta' },
        ]}
        searchValue={search}
        onSearchChange={setSearch}
        selectedId={selected}
        onItemClick={(id) => {
          setSelected(id);
          setDetail(true);
        }}
      />
    );
  }
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<App />));
    expect(container.querySelector('button[aria-label="Beta"]')).toBeNull();
    await act(async () => (container.querySelector('button[aria-label="Alpha"]') as HTMLButtonElement).click());
    expect(container.querySelector('input')).toBeNull();
    await act(async () => container.querySelector('button')!.click());
    expect(container.querySelector('input')!.value).toBe('Alpha');
    expect(container.querySelector('button[aria-label="Alpha"]')!.getAttribute('aria-pressed')).toBe('true');
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});
