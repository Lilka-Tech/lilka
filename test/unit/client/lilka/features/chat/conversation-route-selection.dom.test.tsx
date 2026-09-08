import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act, useState } from 'react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { useConversationRouteSelection } from '@/client/lilka/features/chat/hooks/useConversationRouteSelection';

it('keeps conversation selections in the address and preserves unrelated navigation parameters', async () => {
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
    const [selected, setSelected] = useState<string | null>('a');
    const select = useConversationRouteSelection(setSelected);
    const location = useLocation();
    const navigate = useNavigate();
    return (
      <>
        <output>{location.pathname + location.search}</output>
        <span>{selected ?? 'draft'}</span>
        <button type="button" onClick={() => select('b', { replace: false })}>
          B
        </button>
        <button type="button" onClick={() => select(null, { replace: false })}>
          Draft
        </button>
        <button type="button" onClick={() => navigate(-1)}>
          Back
        </button>
      </>
    );
  }
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  async function click(label: string) {
    await act(async () => {
      [...container.querySelectorAll('button')].find((button) => button.textContent === label)!.click();
    });
  }
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={['/projects/project-a/work?view=conversations&conversation=a']}>
          <App />
        </MemoryRouter>,
      ),
    );
    await click('B');
    expect(container.querySelector('output')!.textContent).toBe('/projects/project-a/work?view=conversations&conversation=b');
    expect(container.querySelector('span')!.textContent).toBe('b');
    await click('Draft');
    expect(container.querySelector('output')!.textContent).toBe('/projects/project-a/work?view=conversations');
    await click('Back');
    expect(container.querySelector('output')!.textContent).toBe('/projects/project-a/work?view=conversations&conversation=b');
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});
