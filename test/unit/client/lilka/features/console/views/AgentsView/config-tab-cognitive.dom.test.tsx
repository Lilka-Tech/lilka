import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { CognitivePolicySchema } from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';

const modelId = '20000000-0000-4000-8000-000000000001';
const backupId = '20000000-0000-4000-8000-000000000002';
const decisionId = '20000000-0000-4000-8000-000000000003';
const agentId = '20000000-0000-4000-8000-000000000004';
const provider = { id: '20000000-0000-4000-8000-000000000005', name: 'Local' };
const decisions = [{ id: decisionId, name: 'Selector', backendKind: 'fake' }];
const models = [
  { id: modelId, name: 'Local writer', provider, supportsTools: true, supportsStreaming: true },
  { id: backupId, name: 'Backup writer', provider, supportsTools: true, supportsStreaming: true },
];
const catalog = [
  ...models.map((model) => ({
    ref: { kind: 'model', id: model.id },
    name: model.name,
    capabilities: ['generation', 'reasoning', 'coding', 'selection', 'structured_output'],
  })),
  { ref: { kind: 'decision', id: decisionId }, name: 'Selector', capabilities: ['selection', 'confidence'] },
];
const baseAgent = {
  id: agentId,
  type: 'internal',
  name: 'Writer',
  description: '',
  scopeType: 'project',
  scopeProjectId: '20000000-0000-4000-8000-000000000006',
  executionSequence: [{ type: 'model', id: modelId, name: 'Local writer', provider }],
  contextStrategy: 'sliding-window',
  toolCallPermissions: [],
  knowledgeLabIds: [],
  knowledgeLabs: [],
  injectSkillMarkdown: false,
  injectKnowledgeContext: false,
  decisionModelId: decisionId,
  decisionMode: 'authority',
  decisionPolicy: null,
  decisionModel: decisions[0],
  cognitivePolicy: null,
};
let mutations: Array<Record<string, unknown>> = [];

mock.module('@/client/lilka/service', () => ({
  setApiTokenGetter: () => undefined,
  trpcClient: {},
  apiTrpc: {},
  apiTrpcClient: {},
  TRPCProvider: ({ children }: { children: unknown }) => children,
  trpc: {
    useUtils: () => ({
      agentRouter: {
        queryAgentById: { invalidate: async () => undefined },
        queryAgents: { invalidate: async () => undefined },
        queryAgentsByProject: { invalidate: async () => undefined },
      },
    }),
    modelRouter: { queryModels: { useQuery: () => ({ data: models }) } },
    acpRouter: { queryAcpProviders: { useQuery: () => ({ data: [] }) } },
    knowledgeLabsRouter: { queryLabs: { useQuery: () => ({ data: [] }) } },
    systemBehaviorRouter: { querySystemBehaviors: { useQuery: () => ({ data: [] }) } },
    agentRouter: {
      queryDecisionModels: { useQuery: () => ({ data: decisions, isLoading: false }) },
      cognitiveEngines: { useQuery: () => ({ data: catalog, isLoading: false }) },
      updateAgent: {
        useMutation: () => ({
          mutate: (input: Record<string, unknown>, callbacks?: { onSuccess?: () => void }) => {
            mutations.push(input);
            callbacks?.onSuccess?.();
          },
        }),
      },
    },
  },
}));

async function withConfig(
  run: (context: {
    container: HTMLDivElement;
    render: (agent: typeof baseAgent | Record<string, unknown>, key?: string) => Promise<void>;
    select: (label: string, value: string) => Promise<void>;
    save: () => Promise<void>;
  }) => Promise<void>,
) {
  mutations = [];
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
    cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { ConfigTab } = await import('@/client/lilka/features/console/views/AgentsView/tabs/ConfigTab');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await run({
      container,
      render: async (agent, key = 'editor') => {
        await act(async () =>
          root.render(
            <MemoryRouter>
              <ConfigTab key={key} agent={agent as never} />
            </MemoryRouter>,
          ),
        );
      },
      select: async (label, value) => {
        await act(async () => {
          const control = container.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`);
          if (!control) throw new Error(`Missing select ${label}`);
          control.value = value;
          control.dispatchEvent(new browser.Event('change', { bubbles: true }));
        });
      },
      save: async () => {
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 850));
        });
      },
    });
  } finally {
    await act(async () => root.unmount());
    container.remove();
    browser.happyDOM.abort();
  }
}

it('persists expanded preset and custom engine routes through Agent API, then reloads and restores legacy (CRU-02/25)', async () => {
  await withConfig(async ({ container, render, select, save }) => {
    await render(baseAgent);
    expect(mutations).toEqual([]);
    await select('Cognitive preset', 'system_1_first');
    await save();
    const expanded = CognitivePolicySchema.parse(mutations.at(-1)?.cognitivePolicy);
    expect(mutations.at(-1)?.id).toBe(agentId);
    expect(Object.keys(mutations.at(-1) ?? {}).sort()).toEqual(['cognitivePolicy', 'id']);
    expect(expanded.controller).toBe('closed');
    expect(expanded.routes.loop?.engines).toEqual([{ kind: 'decision', id: decisionId }]);
    expect(expanded.routes.generation?.engines).toEqual([{ kind: 'model', id: modelId }]);
    expect(container.querySelector('[aria-label="Fast decision model"]')).toBeNull();
    await select('Coding primary engine', `model:${backupId}`);
    await save();
    const saved = CognitivePolicySchema.parse(mutations.at(-1)?.cognitivePolicy);
    expect(saved.preset).toBeUndefined();
    expect(saved.routes.coding?.engines).toEqual([{ kind: 'model', id: backupId }]);
    expect(saved.routes.loop?.engines).toEqual([{ kind: 'decision', id: decisionId }]);
    await render({ ...baseAgent, cognitivePolicy: saved }, 'reload');
    expect(container.querySelector<HTMLSelectElement>('[aria-label="Cognitive preset"]')?.value).toBe('custom');
    expect(container.querySelector<HTMLSelectElement>('[aria-label="Coding primary engine"]')?.value).toBe(`model:${backupId}`);
    await select('Cognitive preset', 'legacy');
    await save();
    expect(mutations.at(-1)).toEqual({ id: agentId, cognitivePolicy: null });
    await act(async () => {
      const legacyControls = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Fast decision model'));
      if (!legacyControls) throw new Error('Missing legacy configuration');
      legacyControls.click();
    });
    expect(container.querySelector<HTMLSelectElement>('[aria-label="Fast decision model"]')?.value).toBe(decisionId);
  });
});

it('keeps the saved generative engine available when moving from legacy System 1 Only to a generative preset (CRU-02/25)', async () => {
  await withConfig(async ({ render, select, save }) => {
    await render({ ...baseAgent, executionStrategy: 'system_1_only' });
    await select('Cognitive preset', 'system_2_only');
    await save();
    const saved = CognitivePolicySchema.parse(mutations.at(-1)?.cognitivePolicy);
    expect(saved.controller).toBe('generative');
    expect(saved.routes.loop?.engines).toEqual([{ kind: 'model', id: modelId }]);
    expect(saved.routes.generation?.engines).toEqual([{ kind: 'model', id: modelId }]);
  });
});

it('creates a closed preset with the configured capable model without requiring a fabricated confidence threshold (CRU-02/05/25)', async () => {
  await withConfig(async ({ container, render, select, save }) => {
    await render({ ...baseAgent, decisionModelId: null, decisionModel: null, decisionMode: 'none' });
    await select('Cognitive preset', 'system_1_only');
    await save();
    const saved = CognitivePolicySchema.parse(mutations.at(-1)?.cognitivePolicy);
    expect(saved.routes.loop?.engines).toEqual([{ kind: 'model', id: modelId }]);
    expect(saved.routes.tool_selection?.engines).toEqual([{ kind: 'model', id: modelId }]);
    expect(Object.values(saved.routes).every((route) => route.minConfidence === undefined)).toBe(true);
    expect(container.textContent).not.toContain('At least one selected engine does not report confidence');
  });
});
