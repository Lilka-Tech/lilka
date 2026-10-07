import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

let writes: Array<Record<string, unknown>> = [];

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({ agentRouter: { invalidate: async () => undefined } }),
    modelRouter: {
      queryModels: {
        useQuery: () => ({
          data: [
            { id: 'choice-model', name: 'Laya typed', interactionKind: 'choice' },
            { id: 'text-model', name: 'Text model', interactionKind: 'generative' },
          ],
        }),
      },
    },
    agentRouter: {
      updateAgent: {
        useMutation: () => ({
          isPending: false,
          mutateAsync: async (input: Record<string, unknown>) => {
            writes.push(input);
            return {};
          },
        }),
      },
    },
  },
}));

async function mount(agent: Record<string, unknown>) {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { DelegatedGenerationCapability } = await import('@/client/lilka/features/workshop/editors/agents/DelegatedGenerationCapability');
  const root = document.createElement('div');
  document.body.append(root);
  const app = createRoot(root);
  writes = [];
  await act(async () => app.render(<DelegatedGenerationCapability agent={agent as never} />));
  return { root, browser, app };
}

it('persists generationModelId when enabling delegated generation for System 1', async () => {
  const { root, browser, app } = await mount({
    id: 'agent-1',
    model: { id: 'choice-model', interactionKind: 'choice' },
    executionSequence: [{ type: 'model', id: 'choice-model' }],
  });
  const toggle = root.querySelector('[role="switch"]') as HTMLButtonElement;
  await act(async () => toggle.click());
  expect(writes.at(-1)).toEqual({ id: 'agent-1', generationModelId: 'text-model' });
  await act(async () => app.unmount());
  browser.happyDOM.abort();
});

it('does not render for System 2 generative agents', async () => {
  const { root, browser, app } = await mount({
    id: 'agent-2',
    executionSequence: [{ type: 'model', id: 'text-model' }],
    model: { id: 'text-model', interactionKind: 'generative' },
  });
  expect(root.querySelector('[data-capability="delegated-generation"]')).toBeNull();
  await act(async () => app.unmount());
  browser.happyDOM.abort();
});
