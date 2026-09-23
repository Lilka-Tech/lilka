import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';

let writes: Array<Record<string, unknown>> = [];
const engineId = '00000000-0000-4000-8000-000000000042';
mock.module('@/client/lilka/service', () => ({ trpc: {
  useUtils: () => ({ agentRouter: { queryAgentsByProject: { invalidate: async () => undefined } } }),
  modelRouter: { queryModels: { useQuery: () => ({ data: [
    { id: 'choice-model', name: 'Laya typed', interactionKind: 'choice' },
    { id: 'text-model', name: 'Text model', interactionKind: 'generative' },
    { id: 'jev-opencode', name: 'jev-1.13-free', interactionKind: 'generative', provider: { name: 'opencode' } },
  ] }) } },
  acpRouter: { queryAcpProviders: { useQuery: () => ({ data: [{ id: 'acp-provider', name: 'Cursor ACP', command: 'cursor' }] }) } },
  decisionEngineRouter: { list: { useQuery: () => ({ data: [{ id: engineId, name: 'Engine padrão System 1', description: 'Decide e repete', isDefault: true }] }) } },
  agentRouter: {
    queryAgentEffectiveRuntime: { useQuery: () => ({ data: null, refetch: async () => undefined }) },
    updateAgent: { useMutation: () => ({ isPending: false, mutateAsync: async (input: Record<string, unknown>) => {
      writes.push(input);
      return { decisionGraph: createSystemOneGraphPreset() };
    } }) },
  },
} }));
mock.module('@/client/lilka/features/projects/harness/sections/AgentRuntimeMatrix', () => ({ AgentRuntimeMatrix: () => null }));

async function mount(test: (root: HTMLDivElement, browser: Window) => Promise<void>, model = true) {
  const browser = new Window();
  Object.assign(globalThis, { window: browser, document: browser.document, HTMLElement: browser.HTMLElement, Node: browser.Node, IS_REACT_ACT_ENVIRONMENT: true });
  const { AgentRuntimeSection } = await import('@/client/lilka/features/workshop/editors/agents/AgentRuntimeSection');
  const root = document.createElement('div'); document.body.append(root);
  const app = createRoot(root);
  writes = [];
  try {
    await act(async () => app.render(<AgentRuntimeSection agent={{
      id: 'agent-1', decisionGraph: model ? createSystemOneGraphPreset() : null,
      decisionEngineId: model ? engineId : null,
      model: model ? { id: 'choice-model', interactionKind: 'choice' } : null,
      executionSequence: model ? [{ type: 'model', id: 'choice-model' }] : [],
    } as never} projectId="project-1" />));
    await test(root, browser);
  } finally {
    await act(async () => app.unmount()); root.remove(); browser.happyDOM.abort();
  }
}

async function select(root: HTMLDivElement, browser: Window, label: string, value: string) {
  const element = root.querySelector<HTMLSelectElement>(`[aria-label="${label}"]`)!;
  await act(async () => { element.value = value; element.dispatchEvent(new browser.Event('change', { bubbles: true })); });
}

it('keeps all models selectable and attaches the default engine when adding System 1', async () => mount(async (root, browser) => {
  const models = root.querySelector<HTMLSelectElement>('[aria-label="Modelo de execução"]')!;
  expect([...models.options].map((item) => item.value)).toContain('text-model');
  await select(root, browser, 'Modelo de execução', 'choice-model');
  expect(writes.at(-1)).toMatchObject({ executionSequence: [{ type: 'model', id: 'choice-model' }], decisionEngineId: engineId });
  expect(root.querySelector('[aria-label="Engine System 1"]')).not.toBeNull();
  expect(root.querySelector('[aria-label="Decision flow diagram"]')).toBeNull();
}, false));

it('permits switching a model Agent to ACP', async () => mount(async (root, browser) => {
  await select(root, browser, 'Tipo de execução', 'acp');
  await select(root, browser, 'Provedor ACP', 'acp-provider');
  expect(writes.at(-1)).toMatchObject({ executionSequence: [{ type: 'acp', id: 'acp-provider' }], decisionEngineId: null });
  expect(root.querySelector('[aria-label="Modelo de execução"]')).toBeNull();
  expect(root.querySelector('[aria-label="Engine System 1"]')).toBeNull();
}));

it('keeps the engine selection outside the Agent graph editor', async () => mount(async (root) => {
  expect(root.querySelector<HTMLSelectElement>('[aria-label="Engine System 1"]')?.value).toBe(engineId);
  expect(root.textContent).toContain('Gerenciar engines no Workshop');
  expect(root.querySelector('[aria-label="Decision flow diagram"]')).toBeNull();
}));

it('explains the actual OpenCode Jev transport capability', async () => mount(async (root, browser) => {
  await select(root, browser, 'Modelo de execução', 'jev-opencode');
  expect(root.textContent).toContain('jev-1.13-free via opencode não expõe a interface tipada de decisão');
  expect(root.querySelector('[aria-label="Engine System 1"]')).toBeNull();
  expect(writes.at(-1)).toMatchObject({ decisionEngineId: null });
}));
