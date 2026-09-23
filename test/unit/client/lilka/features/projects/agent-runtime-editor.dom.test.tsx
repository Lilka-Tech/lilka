import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

const projectId = '50000000-0000-4000-8000-000000000003';

mock.module('@/client/lilka/service', () => ({
  trpc: {
    agentRouter: {
      queryDecisionModels: {
        useQuery: () => ({
          data: [{ id: '22222222-2222-4222-8222-222222222222', name: 'Route' }],
          isLoading: false,
        }),
      },
    },
    modelRouter: {
      queryModels: { useQuery: () => ({ data: [], isLoading: false }) },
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
  const { AgentRuntimeControllerBlock, AgentRuntimeToolsBlock } = await import('@/client/lilka/features/projects/harness/sections/AgentRuntimeBlocks');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const close = async () => {
    await act(async () => root.unmount());
    container.remove();
    browser.happyDOM.abort();
  };
  return {
    AgentRuntimeControllerBlock,
    AgentRuntimeToolsBlock,
    container,
    root,
    close,
    browser,
  };
}

it('renders inherit toggles and explicit controller closed fields (ARTB-01)', async () => {
  const { AgentRuntimeControllerBlock, container, root, close } = await setup();
  let controller = {
    mode: 'inherit' as const,
    controllerMode: 'generative' as const,
    executorKind: 'model' as const,
    modelId: '',
    decisionModelId: '',
    closedEscalationMode: 'none' as const,
  };
  try {
    await act(async () =>
      root.render(
        <AgentRuntimeControllerBlock
          projectId={projectId}
          state={controller}
          onChange={(next) => {
            controller = next;
          }}
        />,
      ),
    );
    expect(container.querySelector('#agent-runtime-controller-heading')).not.toBeNull();
    const inheritCheckbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(inheritCheckbox.checked).toBe(true);
    await act(async () =>
      root.render(
        <AgentRuntimeControllerBlock
          projectId={projectId}
          state={{
            mode: 'explicit',
            controllerMode: 'closed',
            executorKind: 'decision',
            modelId: '',
            decisionModelId: '@jev',
            closedEscalationMode: 'none',
          }}
          onChange={() => {}}
        />,
      ),
    );
    expect(
      [...container.querySelectorAll('select.lk-select')].some((el) => el.textContent?.includes('@jev') || (el as HTMLSelectElement).value === '@jev'),
    ).toBe(true);
  } finally {
    await close();
  }
});

it('renders tools block with inherit and deny field (ARTB-02)', async () => {
  const { AgentRuntimeToolsBlock, container, root, close } = await setup();
  try {
    await act(async () =>
      root.render(
        <AgentRuntimeToolsBlock
          projectId={projectId}
          state={{
            mode: 'inherit',
            executorKind: 'model',
            modelId: '',
            decisionModelId: '',
            deniedToolNames: 'run_shell',
          }}
          onChange={() => {}}
        />,
      ),
    );
    expect(container.textContent?.toLowerCase()).toMatch(/tool|ferramenta|herramienta/);
    expect(container.querySelector('input[type="text"], textarea')).not.toBeNull();
  } finally {
    await close();
  }
});

it('renders the effective runtime as operation rows without hiding long provider names (S1OA-18, S1OA-20, S1OA-21)', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { AgentRuntimeMatrix } = await import('@/client/lilka/features/projects/harness/sections/AgentRuntimeEditor');
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <AgentRuntimeMatrix
          effectivePolicyHash="policy-hash-kept-visible"
          operations={[
            {
              operation: 'tool_selection',
              controller: 'closed',
              engine: {
                kind: 'decision',
                ref: 'laya-id',
                name: 'Laya local custom provider model with a deliberately long readable name',
                capabilities: ['selection', 'confidence'],
              },
              questionKind: 'choice',
              fallbackOn: ['low_confidence'],
              onUnsupported: 'error',
              source: 'agent',
              capabilityScope: {
                allowed: ['advisor:Research', 'jira.search'],
                denied: [],
                dynamicCatalog: true,
              },
              argumentCoverage: {
                status: 'dynamic',
                sources: ['authenticated_identity', 'message_slot'],
              },
              limits: { timeoutMs: 5000, maxRetries: 1, minConfidence: 0.7 },
              status: 'incompatible',
              diagnostics: [
                {
                  code: 'unsupported_kind',
                  message: 'score is not supported for tool_selection',
                },
              ],
              contract: {
                providerNeutral: {
                  kind: 'choice',
                  options: [{ id: 'jira.search' }],
                  defaults: [{ id: 'default-1', label: 'Need details' }],
                  terminal: ['send_tool_result', 'send_default_response', 'ask_user', 'blocked'],
                },
                wire: {
                  questions: {
                    route: {
                      type: 'choice',
                      criteria: { 'jira.search': 'Search tickets' },
                    },
                  },
                },
                normalization: { selectedId: 'normalized.selectedId' },
              },
              materialization: [{ capability: { id: 'jira.search' } }],
              executionLimits: { maxSteps: 12 },
            },
          ]}
        />,
      ),
    );
    expect(container.querySelector('[role="table"]')).not.toBeNull();
    expect(container.querySelectorAll('[role="row"]')).toHaveLength(1);
    expect(container.textContent).toContain('Laya local custom provider model with a deliberately long readable name');
    expect(container.textContent).toContain('choice');
    expect(container.textContent).toContain('low_confidence');
    expect(container.textContent).toContain('agent');
    expect(container.textContent).toContain('2 allowed');
    expect(container.textContent).toContain('Authorized Tools');
    expect(container.textContent).toContain('advisor:Research, jira.search');
    expect(container.textContent).toContain('Direct Tool result');
    expect(container.textContent).toContain('Available');
    expect(container.textContent).toContain('Delegation path');
    expect(container.textContent).toContain('Default responses');
    expect(container.textContent).toContain('Need details');
    expect(container.textContent).toContain('12 steps');
    expect(container.textContent).toContain('authenticated_identity, message_slot');
    expect(container.textContent).toContain('5000 ms');
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('tool_selection: score is not supported');
    expect(container.querySelector('[data-status="incompatible"]')).not.toBeNull();
    const preview = container.querySelector('details');
    expect(preview?.textContent).toContain('Provider-neutral request');
    expect(preview?.textContent).toContain('Provider wire request');
    expect(preview?.textContent).toContain('Normalized response');
    expect(preview?.textContent).toContain('Effect mapping');
    expect(preview?.textContent).toContain('"kind": "choice"');
    expect(preview?.textContent).toContain('normalized.selectedId');
    expect(preview?.textContent).not.toContain('authorization');
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('previews score and noul as distinct provider contracts (S1OA-19)', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { AgentRuntimeOperationPreview } = await import('@/client/lilka/features/projects/components/AgentRuntimeOperationPreview');
  const container = document.createElement('div');
  const root = createRoot(container);
  const base = {
    operation: 'knowledge_selection',
    engine: { kind: 'decision' as const, ref: 'laya-id', name: 'Laya local' },
    source: 'agent' as const,
    status: 'compatible' as const,
    diagnostics: [],
  };
  try {
    await act(async () =>
      root.render(
        <AgentRuntimeOperationPreview
          operation={{
            ...base,
            contract: {
              providerNeutral: { kind: 'score' },
              normalization: {
                expected: 'sum(level.value * probability[index])',
              },
            },
          }}
        />,
      ),
    );
    expect(container.textContent).toContain('"kind": "score"');
    expect(container.textContent).toContain('sum(level.value * probability[index])');
    expect(container.textContent).not.toContain('probabilityTrue');
    await act(async () =>
      root.render(
        <AgentRuntimeOperationPreview
          operation={{
            ...base,
            operation: 'workflow_transition',
            contract: {
              providerNeutral: { kind: 'noul' },
              normalization: {
                probabilityTrue: 'answers[questionId].noul',
                minimum: 0,
                maximum: 1,
              },
            },
          }}
        />,
      ),
    );
    expect(container.textContent).toContain('"kind": "noul"');
    expect(container.textContent).toContain('"probabilityTrue": "answers[questionId].noul"');
    expect(container.textContent).not.toContain('selectedId');
    await act(async () =>
      root.render(
        <AgentRuntimeOperationPreview operation={{ ...base, operation: 'generation', contractReason: 'generative_operation_has_no_system1_contract' }} />,
      ),
    );
    expect(container.textContent).toContain('no System 1 request or response contract applies');
    expect(container.querySelector('pre')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});
