import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

const projectId = '50000000-0000-4000-8000-000000000003';

mock.module('@/client/lilka/service', () => ({
  trpc: {
    agentRouter: {
      queryDecisionModels: { useQuery: () => ({ data: [{ id: '22222222-2222-4222-8222-222222222222', name: 'Route' }], isLoading: false }) },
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
  return { AgentRuntimeControllerBlock, AgentRuntimeToolsBlock, container, root, close, browser };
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
