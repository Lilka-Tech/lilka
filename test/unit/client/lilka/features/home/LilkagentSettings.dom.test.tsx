import { describe, expect, it, mock } from 'bun:test';
import { useLocation } from 'react-router-dom';
import { ToastProvider } from '@/client/lilka/components/molecules/Toast/ToastProvider';
import { AppModeProvider } from '@/client/lilka/contexts/AppModeContext';
import { AuthProvider } from '@/client/lilka/contexts/AuthContext';
import { WorkspaceChromeProvider } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { WorkspacePreferencesProvider } from '@/client/lilka/contexts/WorkspacePreferencesContext';
import { BackgroundProvider } from '@/client/lilka/features/appearance/backgrounds/BackgroundContext';
import { ChatComposer } from '@/client/lilka/features/chat/components/ChatComposer';
import { ChatShellProvider } from '@/client/lilka/features/chat/hooks/useChatShellState';
import { HomePage } from '@/client/lilka/features/home/HomePage';
import { LilkagentSettings } from '@/client/lilka/features/home/LilkagentSettings';
import { renderWithProviders, type TrpcHandlerMap, useClientDom } from '../../../../../harnesses/client-dom.harness';

const AGENT_ID = '00000000-0000-4000-8000-000000000001';
const MODEL_ID = '00000000-0000-4000-8000-000000000010';
const PROVIDER_ID = '00000000-0000-4000-8000-000000000020';
const ACP_ID = '00000000-0000-4000-8000-000000000030';

function makeGlobalLilkagent(overrides: Record<string, unknown> = {}) {
  return {
    id: AGENT_ID,
    type: 'internal',
    name: 'lilkagent',
    description: 'Default global Lilka assistant',
    systemPrompt: 'You are Lil K-agent.',
    acpCommand: null,
    acpArgs: null,
    acpEnv: null,
    acpOptions: null,
    acpProvider: null,
    toolUseMode: 'auto',
    skillUseMode: 'auto',
    mcpUseMode: 'auto',
    toolExecutionMode: 'direct',
    scopeType: 'global',
    scopeProjectId: null,
    model: {
      id: MODEL_ID,
      name: 'gpt-4o-mini',
      interactionKind: 'generative',
      provider: { id: PROVIDER_ID, name: 'openai' },
    },
    fallbackModelIds: [],
    fallbackModels: [],
    executionSequence: [
      {
        type: 'model',
        id: MODEL_ID,
        name: 'gpt-4o-mini',
        provider: { id: PROVIDER_ID, name: 'openai' },
      },
    ],
    contextStrategy: 'sliding_window',
    temperature: 0.7,
    topP: 0.95,
    presencePenalty: 0,
    frequencyPenalty: 0,
    reasoningEffort: null,
    toolCallPermissions: [],
    knowledgeLabIds: [],
    knowledgeLabs: [],
    injectSkillMarkdown: true,
    generativeUiEnabled: true,
    injectKnowledgeContext: true,
    injectProjectMemory: true,
    injectUserMemory: true,
    ioProfile: null,
    explorationConfig: null,
    capabilityModels: null,
    ...overrides,
  };
}

function createBaseHandlers(agentRef: { current: Record<string, unknown> }): TrpcHandlerMap {
  return {
    'agentRouter.queryAgents': () => [agentRef.current],
    'agentRouter.updateAgent': (input: Record<string, unknown>) => {
      const next = { ...agentRef.current };
      if (Array.isArray(input.executionSequence)) {
        const first = input.executionSequence[0] as { type: string; id: string } | undefined;
        if (first?.type === 'acp') {
          next.executionSequence = [{ type: 'acp', id: ACP_ID, name: 'Codex ACP', command: 'codex-acp' }];
          next.acpProvider = { id: ACP_ID, name: 'Codex ACP', command: 'codex-acp' };
          next.model = null;
        } else if (first?.type === 'model') {
          next.executionSequence = [{ type: 'model', id: MODEL_ID, name: 'gpt-4o-mini', provider: { id: PROVIDER_ID, name: 'openai' } }];
          next.model = { id: MODEL_ID, name: 'gpt-4o-mini', interactionKind: 'generative', provider: { id: PROVIDER_ID, name: 'openai' } };
          next.acpProvider = null;
        }
      }
      if ('acpOptions' in input) {
        next.acpOptions = input.acpOptions;
      }
      if ('description' in input) {
        next.description = input.description;
      }
      agentRef.current = next;
      return next;
    },
    'acpRouter.queryAcpProviders': () => [
      {
        id: ACP_ID,
        name: 'Codex ACP',
        command: 'codex-acp',
        args: ['--stdio'],
        envData: {},
      },
    ],
    'acpRouter.discoverOptions': () => ({
      ok: true,
      configOptions: [
        {
          id: 'model',
          name: 'ACP Model',
          type: 'select',
          currentValue: 'gpt-5.4',
          options: [
            { value: 'gpt-5.4', name: 'GPT-5.4' },
            { value: 'gpt-5.3-codex', name: 'GPT-5.3 Codex' },
          ],
        },
      ],
      modes: null,
    }),
    'modelRouter.queryModels': () => [
      {
        id: MODEL_ID,
        name: 'gpt-4o-mini',
        interactionKind: 'generative',
        provider: { id: PROVIDER_ID, name: 'openai' },
      },
    ],
    'providerRouter.queryProviders': () => [
      {
        id: PROVIDER_ID,
        name: 'openai',
        credentials: [],
      },
    ],
    'freeSetupRouter.describeFreeSetup': () => ({
      apiKeys: [],
    }),
    'toolRouter.queryCapabilityCatalog': () => [],
    'skillRouter.querySkills': () => [],
    'mcpRouter.queryMcps': () => [],
    'hookConfigurationRouter.readAgentDotAgentsBindings': () => ({
      agentPath: '~/.agents/agents/lilkagent/AGENT.md',
      hookPack: 'lilka-hooks',
      supportModel: null,
    }),
    'hookConfigurationRouter.listDotAgentsHookPacks': () => ({
      packs: [
        {
          slug: 'lilka-hooks',
          scope: 'user',
          relativePath: '~/.agents/hooks/lilka-hooks',
          definition: { name: 'Lilka Hooks', description: 'Default global hooks' },
          hooks: [],
        },
      ],
    }),
  };
}

describe('LilkagentSettings', () => {
  useClientDom();

  it('edits model/ACP runtime, exposes ACP native options, switches across all 4 tabs, and supports Back to chat', async () => {
    const agentRef = { current: makeGlobalLilkagent() };
    const onBackToChat = mock(() => undefined);

    const view = await renderWithProviders(<LilkagentSettings onBackToChat={onBackToChat} />, {
      route: '/projects?view=home&section=lilkagent',
      trpcHandlers: createBaseHandlers(agentRef),
      strictTrpc: false,
    });

    await view.waitFor(() => {
      expect(view.container.textContent).toContain('gpt-4o-mini');
    });

    // Switch backend to ACP and select Codex ACP.
    const backendSelect = view.container.querySelector<HTMLSelectElement>('#agent-runtime-backend')!;
    expect(backendSelect).not.toBeNull();
    await view.type(backendSelect, 'acp');

    await view.waitFor(() => {
      expect(view.container.querySelector('#agent-runtime-acp')).not.toBeNull();
    });

    const acpSelect = view.container.querySelector<HTMLSelectElement>('#agent-runtime-acp')!;
    await view.type(acpSelect, ACP_ID);

    await view.waitFor(() => {
      expect(
        view.trpcCalls.some(
          (call) =>
            call.path === 'agentRouter.updateAgent' &&
            Array.isArray((call.input as { executionSequence?: unknown[] })?.executionSequence) &&
            (call.input as { executionSequence: Array<{ type: string; id: string }> }).executionSequence[0]?.type === 'acp',
        ),
      ).toBe(true);
    });

    // Once active backend is ACP, AcpNativeOptions appears and can discover & persist options.
    await view.waitFor(() => {
      expect(view.container.textContent).toContain('Codex ACP');
      expect(view.container.querySelector('section[aria-label="Opções nativas de Codex ACP"]')).not.toBeNull();
    });

    const acpSection = view.container.querySelector('section[aria-label="Opções nativas de Codex ACP"]')!;
    const discoverBtn = acpSection.querySelector<HTMLButtonElement>('button')!;
    await view.click(discoverBtn);

    await view.waitFor(() => {
      expect(acpSection.querySelector('select')).not.toBeNull();
    });

    const acpModelSelect = acpSection.querySelector<HTMLSelectElement>('select')!;
    await view.type(acpModelSelect, 'gpt-5.3-codex');

    await view.waitFor(() => {
      expect(
        view.trpcCalls.some(
          (call) => call.path === 'agentRouter.updateAgent' && (call.input as { acpOptions?: Record<string, unknown> })?.acpOptions?.model === 'gpt-5.3-codex',
        ),
      ).toBe(true);
    });

    // Switch across Prompt, Tools & capabilities, and Hooks tabs.
    const tabs = [...view.container.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabs).toHaveLength(4);

    await view.click(tabs[1]!);
    await view.waitFor(() => {
      expect(view.container.textContent).toContain('You are Lil K-agent.');
    });

    await view.click(tabs[2]!);
    await view.waitFor(() => {
      expect(tabs[2]!.getAttribute('aria-selected')).toBe('true');
    });

    await view.click(tabs[3]!);
    await view.waitFor(() => {
      expect(view.container.textContent).toContain('~/.agents/agents/lilkagent/AGENT.md');
    });

    // Back to chat button triggers callback.
    const backBtn = view.container.querySelector<HTMLButtonElement>('[data-testid="lilkagent-settings-back-to-chat"]')!;
    await view.click(backBtn);
    expect(onBackToChat).toHaveBeenCalledTimes(1);
  });

  it('shows unconfigured hint when Lil K-agent has neither model nor ACP assigned', async () => {
    const agentRef = {
      current: makeGlobalLilkagent({
        model: null,
        acpProvider: null,
        executionSequence: [],
      }),
    };

    const view = await renderWithProviders(<LilkagentSettings />, {
      route: '/projects?view=home&section=lilkagent',
      trpcHandlers: createBaseHandlers(agentRef),
      strictTrpc: false,
    });

    await view.waitFor(() => {
      expect(view.container.textContent).toContain('Not configured');
      expect(view.container.textContent).toContain('Select a model or ACP below');
    });
  });

  it('places the Lil K-agent settings gear next to the attachment button only when onOpenAgentSettings is provided and hides agent dropdown when omitted', async () => {
    const onOpenSettings = mock(() => undefined);
    const agentRef = { current: makeGlobalLilkagent() };

    const homeComposer = await renderWithProviders(
      <ChatComposer onSend={() => undefined} agents={[agentRef.current as never]} selectedAgentId={AGENT_ID} onOpenAgentSettings={onOpenSettings} />,
      {
        trpcHandlers: createBaseHandlers(agentRef),
        strictTrpc: false,
      },
    );

    const attachBtn = homeComposer.container.querySelector<HTMLButtonElement>('button[aria-label="Attach files"]')!;
    const gearBtn = homeComposer.container.querySelector<HTMLButtonElement>('[data-testid="composer-lilkagent-settings"]')!;
    expect(attachBtn).not.toBeNull();
    expect(gearBtn).not.toBeNull();
    // Gear button is immediately adjacent to the AttachmentPicker wrapper in the composer toolbar.
    expect(attachBtn.parentElement?.nextElementSibling).toBe(gearBtn);
    // No agent picker dropdown when onAgentChange is omitted (homeMode).
    expect(homeComposer.container.querySelector('select[aria-label*="Agent"], select[aria-label*="Select agent"]')).toBeNull();

    await homeComposer.click(gearBtn);
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    await homeComposer.unmount();

    // Non-home composer omits the Lil K-agent settings gear button.
    const projectComposer = await renderWithProviders(
      <ChatComposer onSend={() => undefined} agents={[agentRef.current as never]} selectedAgentId={AGENT_ID} onAgentChange={() => undefined} />,
      {
        trpcHandlers: createBaseHandlers(agentRef),
        strictTrpc: false,
      },
    );
    expect(projectComposer.container.querySelector('[data-testid="composer-lilkagent-settings"]')).toBeNull();
  });

  it('keeps HomePage locked exclusively to lilkagent without an agent dropdown (even when ACP_DIRECT agents exist) and opens settings from the composer gear', async () => {
    const agentRef = { current: makeGlobalLilkagent() };
    const openCodeAgent = {
      ...makeGlobalLilkagent({
        id: '00000000-0000-4000-8000-000000000099',
        type: 'acp_direct',
        name: 'OpenCode',
        model: null,
        acpProvider: { id: ACP_ID, name: 'OpenCode', command: 'opencode' },
        executionSequence: [{ type: 'acp', id: ACP_ID, name: 'OpenCode', command: 'opencode' }],
      }),
    };

    function LocationProbe() {
      const location = useLocation();
      return <output data-testid="home-location-probe">{`${location.pathname}${location.search}`}</output>;
    }

    const view = await renderWithProviders(
      <AppModeProvider>
        <AuthProvider>
          <WorkspacePreferencesProvider>
            <WorkspaceChromeProvider>
              <BackgroundProvider>
                <ToastProvider>
                  <ChatShellProvider>
                    <HomePage />
                    <LocationProbe />
                  </ChatShellProvider>
                </ToastProvider>
              </BackgroundProvider>
            </WorkspaceChromeProvider>
          </WorkspacePreferencesProvider>
        </AuthProvider>
      </AppModeProvider>,
      {
        route: '/projects?view=home',
        trpcHandlers: {
          ...createBaseHandlers(agentRef),
          'agentRouter.queryAgents': () => [agentRef.current, openCodeAgent],
          'conversationRouter.queryConversations': () => [],
          'messageRouter.queryExecutorReadiness': () => ({ status: 'ready' }),
          'userSettingsRouter.queryUserSettings': () => ({ localDisplayName: 'Dev' }),
        },
        strictTrpc: false,
      },
    );

    await view.waitFor(() => {
      expect(view.container.querySelector('[data-testid="composer-lilkagent-settings"]')).not.toBeNull();
    });

    // Exclusively lilkagent: no agent selector dropdown and no OpenCode harness option.
    expect(view.container.querySelector('select[aria-label*="Agent"], select[aria-label*="Select agent"]')).toBeNull();
    expect(view.container.textContent).not.toContain('OpenCode');

    // Gear button sits right next to the attachment button and navigates to Lil K-agent settings.
    const attachBtn = view.container.querySelector<HTMLButtonElement>('button[aria-label="Attach files"]')!;
    const gearBtn = view.container.querySelector<HTMLButtonElement>('[data-testid="composer-lilkagent-settings"]')!;
    expect(attachBtn.parentElement?.nextElementSibling).toBe(gearBtn);

    await view.click(gearBtn);
    await view.waitFor(() => {
      expect(view.container.querySelector('[data-testid="home-location-probe"]')?.textContent).toBe('/projects?view=home&section=lilkagent');
    });
  });
});
