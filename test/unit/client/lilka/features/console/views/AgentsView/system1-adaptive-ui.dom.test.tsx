import { afterEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { setUiLanguage, t as uiText } from '@/client/lilka/i18n';

const createAgentCalls: Array<Record<string, unknown>> = [];
const systemOneAgent = {
  id: '20000000-0000-4000-8000-000000000021',
  type: 'internal',
  cognitiveKind: 'system1',
  name: 'Code Explorer (System 1)',
  description: 'Pure System 1 explorer',
  systemPrompt: 'Prioritize concurrency issues.',
  scopeType: 'project',
  scopeProjectId: '20000000-0000-4000-8000-000000000099',
  model: null,
  executionSequence: [],
  contextStrategy: 'sliding-window',
  toolCallPermissions: [],
  knowledgeLabIds: [],
  knowledgeLabs: [],
  injectSkillMarkdown: false,
  injectKnowledgeContext: false,
  injectProjectMemory: false,
  injectUserMemory: false,
  generativeUiEnabled: false,
  explorationConfig: {
    enabledDomains: ['filesystem', 'code'],
    beamWidth: 3,
    maxSteps: 12,
    selectionStrategy: 'choice',
  },
};

mock.module('@/client/lilka/service', () => ({
  codingAgentsTrpc: { cloudTasks: { subscribeAgencyCloudTasks: { useSubscription: () => ({ data: null, error: null, status: 'idle' }) } } },
  codingAgentsTrpcClient: { cloudTasks: { subscribeAgencyCloudTasks: { subscribe: () => ({ unsubscribe() {} }) } } },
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
      projectRouter: {
        queryProjectById: { invalidate: async () => undefined },
        queryProjects: { invalidate: async () => undefined },
      },
    }),
    modelRouter: {
      queryModels: {
        useQuery: () => ({
          data: [
            { id: 'choice-1', name: 'Laya typed', interactionKind: 'choice', provider: { name: 'typesafe' } },
            { id: 'gen-1', name: 'GPT-5', interactionKind: 'generative', provider: { name: 'openai' } },
          ],
          isLoading: false,
        }),
      },
    },
    freeSetupRouter: { describeFreeSetup: { useQuery: () => ({ data: null }) } },
    acpRouter: { queryAcpProviders: { useQuery: () => ({ data: [{ id: 'acp-1', name: 'Claude ACP', command: 'claude' }], isLoading: false }) } },
    mcpRouter: { queryMcps: { useQuery: () => ({ data: [{ id: 'mcp-1', name: 'Datadog', transport: 'stdio' }], isLoading: false, isError: false }) } },
    skillRouter: {
      querySkills: { useQuery: () => ({ data: [], isLoading: false, isError: false }) },
      cloneSkillToProject: { useMutation: () => ({ isPending: false, mutate: () => undefined }) },
    },
    skillGroupRouter: { querySkillGroups: { useQuery: () => ({ data: [], isLoading: false, isError: false }) } },
    toolRouter: { queryCapabilityCatalog: { useQuery: () => ({ data: [], isLoading: false, isError: false }) } },
    capabilityCatalogRouter: { list: { useQuery: () => ({ data: [], isLoading: false, isError: false }) } },
    pluginRouter: {
      listPlugins: { useQuery: () => ({ data: [], isLoading: false, isError: false }) },
      listAgentPluginBindings: { useQuery: () => ({ data: [], isLoading: false, isError: false }) },
      bindPluginComponent: { useMutation: () => ({ isPending: false, mutate: () => undefined }) },
      unbindPluginComponent: { useMutation: () => ({ isPending: false, mutate: () => undefined }) },
    },
    agentRouter: {
      queryAgentsByProject: { useQuery: () => ({ data: [systemOneAgent], isLoading: false, isError: false }) },
      queryAgentEffectiveRuntime: { useQuery: () => ({ data: null, refetch: async () => undefined }) },
      updateAgent: { useMutation: () => ({ isPending: false, isError: false, mutate: () => undefined, mutateAsync: async () => ({}) }) },
      createAgent: {
        useMutation: (opts?: { onSuccess?: (agent: { id: string }) => void }) => ({
          isPending: false,
          mutate: (input: Record<string, unknown>) => {
            createAgentCalls.push(input);
            opts?.onSuccess?.({ id: 'new-s1-id' });
          },
        }),
      },
    },
  },
}));

async function withDom(run: (host: HTMLDivElement, browser: Window) => Promise<void>) {
  createAgentCalls.length = 0;
  setUiLanguage('en');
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
  const host = document.createElement('div');
  document.body.append(host);
  try {
    await run(host, browser);
  } finally {
    host.remove();
    browser.happyDOM.abort();
  }
}

describe('System 1 adaptive agent UI', () => {
  afterEach(() => setUiLanguage('en'));

  it('adapts PromptTab into Exploration Focus without stale Workshop -> Engines copy', async () => {
    await withDom(async (host) => {
      const { PromptTab } = await import('@/client/lilka/features/console/views/AgentsView/tabs/PromptTab');
      const root = createRoot(host);
      await act(async () => root.render(<PromptTab agent={systemOneAgent as never} />));
      expect(host.textContent).toContain(uiText('agents.prompt.system1Title'));
      expect(host.textContent).toContain(uiText('agents.prompt.system1Notice'));
      expect(host.textContent).not.toContain('Workshop → Engines');
      await act(async () => root.unmount());
    });
  });

  it('shows only read-only MCP facets in SkillsTab for System 1 agents', async () => {
    await withDom(async (host) => {
      const { SkillsTab } = await import('@/client/lilka/features/console/views/AgentsView/tabs/SkillsTab');
      const root = createRoot(host);
      await act(async () =>
        root.render(
          <MemoryRouter>
            <SkillsTab agent={systemOneAgent as never} />
          </MemoryRouter>,
        ),
      );
      expect(host.textContent).toContain(uiText('agents.capabilities.system1Notice'));
      expect(host.textContent).toContain('Datadog');
      expect(host.textContent).not.toContain('Plugins');
      expect(host.textContent).not.toContain('Execution modes');
      expect(host.querySelector('[aria-label="Search tools"]')).toBeNull();
      expect(host.querySelector('[aria-label="Search skills"]')).toBeNull();
      await act(async () => root.unmount());
    });
  });

  it('hides Hooks tab, relabels Prompt to Exploration Focus, and adapts header meta in AgentEditorShell', async () => {
    await withDom(async (host) => {
      const { AgentEditorShell } = await import('@/client/lilka/features/workshop/editors/agents/AgentEditorShell');
      const root = createRoot(host);
      await act(async () =>
        root.render(
          <MemoryRouter>
            <AgentEditorShell
              agentId={systemOneAgent.id}
              section="overview"
              onSectionChange={() => undefined}
              projectId={systemOneAgent.scopeProjectId}
              toast={{ showSuccess: () => undefined, showInfo: () => undefined }}
            />
          </MemoryRouter>,
        ),
      );
      expect(host.textContent).toContain(uiText('agents.section.explorationFocus'));
      expect(host.textContent).not.toContain('0 skills');
      expect(host.textContent).not.toContain('0 tools');
      const navButtons = [...host.querySelectorAll('nav button, [role="tab"]')].map((el) => el.textContent?.trim());
      expect(navButtons.some((label) => label === 'Hooks')).toBe(false);
      await act(async () => root.unmount());
    });
  });

  it('creates a pure System 1 agent in NewAgentDialog without LLM sampling params', async () => {
    await withDom(async (host, browser) => {
      const { NewAgentDialog } = await import('@/client/lilka/features/console/views/AgentsView/NewAgentDialog');
      const root = createRoot(host);
      let created: [string, string | undefined] | null = null;
      await act(async () =>
        root.render(
          <NewAgentDialog
            onClose={() => undefined}
            onCreated={(id, section) => {
              created = [id, section];
            }}
            scopeProjectId={systemOneAgent.scopeProjectId}
          />,
        ),
      );
      const kindSelect = host.querySelector<HTMLSelectElement>(`select[aria-label="${uiText('agents.new.cognitiveKind')}"]`)!;
      await act(async () => {
        kindSelect.value = 'system1';
        kindSelect.dispatchEvent(new browser.Event('change', { bubbles: true }));
      });
      expect(host.querySelector(`select[aria-label="${uiText('components.initial.backend.optional.e163b4')}"]`)).toBeNull();
      const modelSelect = host.querySelector<HTMLSelectElement>(`select[aria-label="${uiText('agentRuntime.system1.modelLabel')}"]`)!;
      const optionTexts = [...modelSelect.options].map((o) => o.textContent);
      expect(optionTexts).toContain(uiText('agentRuntime.system1.inheritDefault'));
      expect(optionTexts).toContain('Laya typed');
      expect(optionTexts).not.toContain('GPT-5');

      const nameInput = host.querySelector<HTMLInputElement>('form input')!;
      await act(async () => {
        const reactPropsKey = Object.keys(nameInput).find((key) => key.startsWith('__reactProps$'));
        const props = reactPropsKey ? (nameInput as unknown as Record<string, { onChange?: (event: unknown) => void }>)[reactPropsKey] : undefined;
        props?.onChange?.({ target: { value: 'My Explorer' }, currentTarget: { value: 'My Explorer' } });
      });
      const form = host.querySelector('form')!;
      await act(async () => {
        form.dispatchEvent(new browser.Event('submit', { bubbles: true, cancelable: true }));
      });
      if (createAgentCalls.length === 0) {
        throw new Error(`Submit did not fire createAgent. Alert: ${host.querySelector('[role="alert"]')?.textContent ?? 'none'}`);
      }
      expect(createAgentCalls[0]).toMatchObject({
        name: 'My Explorer',
        cognitiveKind: 'system1',
        executionSequence: [],
      });
      expect(createAgentCalls[0]?.temperature).toBeUndefined();
      expect(created).toEqual(['new-s1-id', 'identity']);
      await act(async () => root.unmount());
    });
  });
});
