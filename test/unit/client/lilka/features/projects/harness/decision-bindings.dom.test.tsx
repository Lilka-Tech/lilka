import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

const first = '50000000-0000-4000-8000-000000000001';
const second = '50000000-0000-4000-8000-000000000002';
const projectId = '50000000-0000-4000-8000-000000000003';
const requirements = [
  { ref: `decision-model:${first}`, name: 'Route selector', backendKind: 'jev', externalModelId: 'routing', localId: null },
  { ref: `decision-model:${second}`, name: 'Memory selector', backendKind: 'jev', externalModelId: 'memory', localId: null },
];
const catalog = [
  { id: first, name: 'Local route', backendKind: 'jev' },
  { id: second, name: 'Local memory', backendKind: 'jev' },
];
const saved: Array<Record<string, unknown>> = [];
let queryError: Error | null = null;
let mutationError: Error | null = null;
let complete: (() => Promise<void>) | undefined;
mock.module('@/client/lilka/service', () => ({
  trpc: {
    agentRouter: { queryDecisionModels: { useQuery: () => ({ data: catalog, isLoading: false, error: queryError }) } },
    harnessRouter: {
      reconcile: {
        useMutation: (options: { onSuccess: () => Promise<void> }) => {
          complete = options.onSuccess;
          return { mutate: (payload: Record<string, unknown>) => saved.push(payload), isPending: false, error: mutationError, reset: () => {} };
        },
      },
    },
  },
}));

async function setup() {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { HarnessDecisionBindings } = await import('@/client/lilka/features/projects/harness/sections/HarnessDecisionBindings');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const change = async (select: HTMLSelectElement, value: string) => {
    await act(async () => {
      select.value = value;
      select.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
  };
  const close = async () => {
    await act(async () => root.unmount());
    container.remove();
    browser.happyDOM.abort();
    queryError = null;
    mutationError = null;
    saved.length = 0;
  };
  return { HarnessDecisionBindings, container, root, change, close };
}

it('requires explicit distinct decision engine bindings and submits the existing reconcile API (CRU-05/08)', async () => {
  const { HarnessDecisionBindings, container, root, change, close } = await setup();
  let refreshed = 0;
  try {
    await act(async () =>
      root.render(
        <HarnessDecisionBindings
          projectId={projectId}
          requirements={requirements}
          onReconciled={async () => {
            refreshed += 1;
          }}
        />,
      ),
    );
    const select = [...container.querySelectorAll<HTMLSelectElement>('select')];
    const submit = container.querySelector<HTMLButtonElement>('button');
    expect(select).toHaveLength(2);
    expect(select[0]?.value).toBe('');
    expect(select[1]?.value).toBe('');
    expect(submit?.disabled).toBe(true);
    expect(container.textContent).toContain('routing');
    expect(container.textContent).toContain('memory');
    await change(select[0], first);
    expect(select[1]?.querySelector<HTMLOptionElement>(`option[value="${first}"]`)?.disabled).toBe(true);
    expect(submit?.disabled).toBe(true);
    await change(select[1], second);
    expect(submit?.disabled).toBe(false);
    await act(async () => submit?.click());
    expect(saved).toEqual([{ projectId, decisionBindings: { [requirements[0].ref]: first, [requirements[1].ref]: second } }]);
    await act(async () => complete?.());
    expect(refreshed).toBe(1);
    await act(async () =>
      root.render(
        <HarnessDecisionBindings projectId={projectId} requirements={requirements.map((item, index) => ({ ...item, localId: catalog[index].id }))} />,
      ),
    );
    expect([...container.querySelectorAll<HTMLSelectElement>('select')].map((item) => item.value)).toEqual([first, second]);
  } finally {
    await close();
  }
});

it('retains visible missing bindings, surfaces load/apply errors and supports older status without requirements (CRU-05/08)', async () => {
  const { HarnessDecisionBindings, container, root, close } = await setup();
  try {
    const missingId = '50000000-0000-4000-8000-000000000009';
    queryError = new Error('Catalog unavailable');
    await act(async () => root.render(<HarnessDecisionBindings projectId={projectId} requirements={[{ ...requirements[0], localId: missingId }]} />));
    expect(container.textContent).toContain(missingId);
    expect(container.textContent).toContain('Catalog unavailable');
    expect(container.querySelector<HTMLButtonElement>('button')?.disabled).toBe(true);
    queryError = null;
    mutationError = new Error('Engine binding was removed');
    await act(async () => root.render(<HarnessDecisionBindings projectId={projectId} requirements={requirements} />));
    expect(container.textContent).toContain('Engine binding was removed');
    await act(async () => root.render(<HarnessDecisionBindings projectId={projectId} />));
    expect(container.textContent).toBe('');
    expect(container.querySelectorAll('select')).toHaveLength(0);
  } finally {
    await close();
  }
});

it('preserves explicit choices across status polling and isolates them by project (CRU-05/08)', async () => {
  const { HarnessDecisionBindings, container, root, change, close } = await setup();
  try {
    await act(async () => root.render(<HarnessDecisionBindings projectId={projectId} requirements={[requirements[0]]} />));
    await change(container.querySelector<HTMLSelectElement>('select')!, second);
    await act(async () => root.render(<HarnessDecisionBindings projectId={projectId} requirements={[{ ...requirements[0] }]} />));
    expect(container.querySelector<HTMLSelectElement>('select')?.value).toBe(second);
    await act(async () => root.render(<HarnessDecisionBindings projectId={first} requirements={[{ ...requirements[0], localId: first }]} />));
    expect(container.querySelector<HTMLSelectElement>('select')?.value).toBe(first);
    await act(async () => container.querySelector<HTMLButtonElement>('button')?.click());
    expect(saved.at(-1)).toEqual({ projectId: first, decisionBindings: { [requirements[0].ref]: first } });
  } finally {
    await close();
  }
});
