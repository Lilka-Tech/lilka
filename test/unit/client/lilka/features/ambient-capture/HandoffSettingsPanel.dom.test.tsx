import { beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { t as uiText } from '@/client/lilka/i18n';
import { DEFAULT_HANDOFF_CONFIG, type HandoffConfig, type HandoffTopologySummary } from '@/shared/models/handoff.schema';

const catalogModels = [
  {
    id: 'm-jev',
    name: 'typesafe/jev-latest',
    interactionKind: 'choice',
    inputModalities: ['text'],
    outputModalities: ['decision:choice', 'decision:noul', 'decision:score'],
    pipelineTag: null,
    provider: { id: 'p-jev', name: 'typesafe' },
  },
  {
    id: 'm-llm-vision',
    name: 'gpt-4o',
    interactionKind: 'generative',
    inputModalities: ['text', 'image'],
    outputModalities: ['text'],
    pipelineTag: 'image-text-to-text',
    provider: { id: 'p-openai', name: 'openai' },
  },
  {
    id: 'm-stt',
    name: 'whisper-large-v3',
    interactionKind: 'transcription',
    inputModalities: ['audio'],
    outputModalities: ['transcription'],
    pipelineTag: 'automatic-speech-recognition',
    provider: { id: 'p-groq', name: 'groq' },
  },
  {
    id: 'm-tts',
    name: 'tts-1-hd',
    interactionKind: 'media',
    inputModalities: ['text'],
    outputModalities: ['audio'],
    pipelineTag: 'text-to-speech',
    provider: { id: 'p-openai', name: 'openai' },
  },
  {
    id: 'm-live',
    name: 'gemini-2.5-flash-live',
    interactionKind: 'generative',
    inputModalities: ['text', 'image', 'audio', 'video'],
    outputModalities: ['text', 'audio'],
    pipelineTag: 'any-to-any',
    provider: { id: 'p-google', name: 'google' },
  },
  {
    id: 'm-vl-dedicated',
    name: 'qwen/qwen3-vl-8b-instruct',
    interactionKind: 'generative',
    inputModalities: ['text', 'image'],
    outputModalities: ['text'],
    pipelineTag: 'image-text-to-text',
    provider: { id: 'p-openrouter', name: 'openrouter' },
  },
  {
    id: 'm-gemini-http',
    name: 'google/gemini-2.5-flash-lite',
    interactionKind: 'generative',
    inputModalities: ['text', 'image', 'audio', 'video'],
    outputModalities: ['text'],
    pipelineTag: null,
    provider: { id: 'p-openrouter', name: 'openrouter' },
  },
  {
    id: 'm-music',
    name: 'google/lyria-3-pro-preview',
    interactionKind: 'media',
    inputModalities: ['text', 'image'],
    outputModalities: ['text', 'audio'],
    pipelineTag: 'text-to-audio',
    provider: { id: 'p-openrouter', name: 'openrouter' },
  },
];

const mcpServers = [
  { id: '11111111-1111-4111-8111-111111111111', name: 'open-computer-use-local', connectionStatus: 'connected' },
  { id: '22222222-2222-4222-8222-222222222222', name: 'access-broker', connectionStatus: 'disconnected' },
];

let currentConfig: HandoffConfig = structuredClone(DEFAULT_HANDOFF_CONFIG);
let currentTopology: HandoffTopologySummary = {
  topologyId: 'decisions_llm',
  ready: true,
  label: 'Dual-Process (Decisions S1 + LLM)',
  description: 'Decisions handles fast AX navigation while LLM steps in for multi-step planning.',
  activePieces: ['decisions', 'llm'],
  primaryRole: 'decisions',
  supportsFreeTextGeneration: true,
  supportsVisualGrounding: false,
  supportsLiveStreaming: false,
  supportsVoiceInput: true,
  supportsVoiceOutput: false,
  liveProtocol: null,
  warnings: ['No Image or Live visual model is configured.'],
};

let probeResponse: {
  ok: boolean;
  mode: 'registered_mcp' | 'managed_stdio' | 'unconfigured';
  pid: number | null;
  appCount: number;
  tools: string[];
  error?: string;
} | null = null;

let probeCalledCount = 0;
const updatePatches: Array<Partial<HandoffConfig>> = [];
const invalidatedKeys: string[] = [];

const sessionsFixture = [
  {
    id: '33333333-3333-4333-8333-333333333333',
    title: 'Open Calculator',
    topologyId: 'decisions_llm',
    activePieces: ['decisions', 'llm'],
    outputMode: 'text',
    status: 'completed',
    turnCount: 2,
    actionCount: 4,
    transcriptSummary: 'User: Open Calculator and compute 12 x 8\nHandoff: Result is 96.',
    timelineJson: JSON.stringify([
      { seq: 1, kind: 'session_started', timestampMs: 1_700_000_000_000, detail: { topologyId: 'decisions_llm', frameJpegBase64: 'SHOULD_NOT_SHOW' } },
      { seq: 2, kind: 'action_executed', timestampMs: 1_700_000_001_000, detail: { kind: 'click', executed: true } },
    ]),
    startedAt: new Date('2026-12-24T12:00:00Z'),
    endedAt: new Date('2026-12-24T12:01:00Z'),
  },
];

const playbooksFixture = [
  {
    id: '44444444-4444-4444-8444-444444444444',
    bundleId: 'com.tinyspeck.slackmacgap',
    appName: 'Slack',
    intentTitle: 'Jump to channel or DM',
    keywords: ['channel', 'dm'],
    steps: [{ kind: 'press_key', key: 'k', modifiers: ['command'], note: 'Open Slack quick switcher' }],
    source: 'builtin' as const,
    successCount: 3,
    lastUsedAt: null,
    createdAt: new Date('2026-12-24T10:00:00Z'),
    updatedAt: new Date('2026-12-24T10:00:00Z'),
  },
  {
    id: '55555555-5555-4555-8555-555555555555',
    bundleId: 'com.linear',
    appName: 'Linear',
    intentTitle: 'Custom triage shortcut',
    keywords: ['triage'],
    steps: [{ kind: 'press_key', key: 't', modifiers: ['command', 'shift'], note: 'Open triage' }],
    source: 'user' as const,
    successCount: 1,
    lastUsedAt: null,
    createdAt: new Date('2026-12-24T11:00:00Z'),
    updatedAt: new Date('2026-12-24T11:00:00Z'),
  },
];

const upsertedPlaybooks: unknown[] = [];
const deletedPlaybookIds: string[] = [];

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      handoffRouter: {
        getConfig: {
          invalidate: async () => {
            invalidatedKeys.push('handoffRouter.getConfig');
          },
        },
        previewTopology: {
          invalidate: async () => {
            invalidatedKeys.push('handoffRouter.previewTopology');
          },
        },
      },
    }),
    handoffRouter: {
      getConfig: { useQuery: () => ({ data: currentConfig, isLoading: false, refetch: async () => undefined }) },
      previewTopology: { useQuery: () => ({ data: currentTopology, isLoading: false, refetch: async () => undefined }) },
      updateConfig: {
        useMutation: (opts?: { onSuccess?: () => Promise<void> | void }) => ({
          mutate: (patch: Partial<HandoffConfig>) => {
            updatePatches.push(patch);
            currentConfig = {
              ...currentConfig,
              ...patch,
              slots: patch.slots ? { ...currentConfig.slots, ...patch.slots } : currentConfig.slots,
            };
            void opts?.onSuccess?.();
          },
          isPending: false,
          error: null,
        }),
      },
      probeDesktopControl: {
        useMutation: () => ({
          mutate: () => {
            probeCalledCount += 1;
          },
          isPending: false,
          data: probeResponse ?? undefined,
          error: null,
        }),
      },
      listSessions: { useQuery: () => ({ data: sessionsFixture, isLoading: false, refetch: async () => undefined }) },
      deleteSession: {
        useMutation: () => ({
          mutate: () => undefined,
          isPending: false,
        }),
      },
      listPlaybooks: { useQuery: () => ({ data: playbooksFixture, isLoading: false, refetch: async () => undefined }) },
      upsertPlaybook: {
        useMutation: (opts?: { onSuccess?: () => void }) => ({
          mutate: (payload: unknown) => {
            upsertedPlaybooks.push(payload);
            opts?.onSuccess?.();
          },
          isPending: false,
        }),
      },
      deletePlaybook: {
        useMutation: () => ({
          mutate: (payload: { id: string }) => {
            deletedPlaybookIds.push(payload.id);
          },
          isPending: false,
        }),
      },
    },
    modelRouter: {
      queryModels: { useQuery: () => ({ data: catalogModels, isLoading: false }) },
    },
    providerRouter: {
      queryProviders: {
        useQuery: () => ({
          data: [
            { id: 'p-jev', name: 'typesafe', baseUrl: 'http://127.0.0.1:8000', billingMode: 'local' },
            { id: 'p-openai', name: 'openai', baseUrl: 'https://api.openai.com/v1', billingMode: 'metered', hasApiKey: true },
            { id: 'p-google', name: 'google', baseUrl: 'https://generativelanguage.googleapis.com', billingMode: 'metered', hasApiKey: true },
          ],
          isLoading: false,
        }),
      },
    },
    ambientCaptureRouter: {
      getGlobalModelSlots: {
        useQuery: () => ({
          data: {
            decisions: 'm-jev',
            transcriptCleanup: 'm-llm-vision',
            imageInput: null,
            audioGeneration: null,
            live: null,
            transcription: 'm-stt',
          },
        }),
      },
    },
    mcpRouter: {
      queryMcps: { useQuery: () => ({ data: mcpServers, isLoading: false }) },
    },
  },
}));

const { HandoffSettingsPanel } = await import('@/client/lilka/features/ambient-capture/HandoffSettingsPanel');
const { HandoffSessionsTab } = await import('@/client/lilka/features/ambient-capture/HandoffSessionsTab');

function setupDom() {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    Event: browser.Event,
    InputEvent: browser.InputEvent,
    KeyboardEvent: browser.KeyboardEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  return browser;
}

function setNativeValue(element: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto = element.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  descriptor?.set?.call(element, value);
  element.dispatchEvent(new window.Event('input', { bubbles: true }));
  element.dispatchEvent(new window.Event('change', { bubbles: true }));
}

const expectSelectOptionValues = (root: ParentNode, slotKey: string) => {
  const select = root.querySelector(`select[data-slot-select="${slotKey}"]`) as HTMLSelectElement | null;
  return [...(select?.querySelectorAll('option') ?? [])].map((opt) => opt.value);
};

function assertSlotFilteringAndGroups(container: HTMLElement) {
  // Zero opaque "default" option: slots either display the real resolved model or explicit Unconfigured / Disabled
  expect(expectSelectOptionValues(container, 'decisions')).toEqual(['disabled', 'm-jev']);
  expect(expectSelectOptionValues(container, 'llm')).toEqual(['disabled', 'm-live', 'm-llm-vision', 'm-gemini-http', 'm-vl-dedicated']);
  expect(expectSelectOptionValues(container, 'image')).toEqual(['', 'disabled', 'm-vl-dedicated', 'm-live', 'm-llm-vision', 'm-gemini-http']);
  expect(expectSelectOptionValues(container, 'voiceTts')).toEqual(['', 'disabled', 'm-live', 'm-tts']);
  expect(expectSelectOptionValues(container, 'live')).toEqual(['', 'disabled', 'm-live']);
  expect(container.querySelector('select[data-slot-select="voiceStt"]')).toBeNull();

  // Dedicated VLMs appear inside the first optgroup ahead of multimodal LLMs
  const imageGroups = [...(container.querySelectorAll('select[data-slot-select="image"] optgroup') ?? [])];
  expect(imageGroups.map((group) => group.getAttribute('label'))).toEqual([
    uiText('handoff.slotGroup.dedicatedVision'),
    uiText('handoff.slotGroup.multimodalVision'),
  ]);
}

describe('HandoffSettingsPanel', () => {
  beforeEach(() => {
    currentConfig = structuredClone(DEFAULT_HANDOFF_CONFIG);
    currentTopology = {
      topologyId: 'decisions_llm',
      ready: true,
      label: 'Dual-Process (Decisions S1 + LLM)',
      description: 'Decisions handles fast AX navigation while LLM steps in for multi-step planning.',
      activePieces: ['decisions', 'llm'],
      primaryRole: 'decisions',
      supportsFreeTextGeneration: true,
      supportsVisualGrounding: false,
      supportsLiveStreaming: false,
      supportsVoiceInput: true,
      supportsVoiceOutput: false,
      liveProtocol: null,
      warnings: ['No Image or Live visual model is configured.'],
    };
    probeResponse = null;
    probeCalledCount = 0;
    updatePatches.length = 0;
    invalidatedKeys.length = 0;
    upsertedPlaybooks.length = 0;
    deletedPlaybookIds.length = 0;
  });

  it('renders live topology preview, filters each slot selector by model capability, and saves slot changes with cache invalidation', async () => {
    const browser = setupDom();
    let syncConfigCalls = 0;
    (browser as unknown as { electronAPI?: unknown }).electronAPI = {
      isElectron: true,
      ambient: {
        syncConfig: async () => {
          syncConfigCalls += 1;
          return { ok: true };
        },
      },
    };

    const { createRoot } = await import('react-dom/client');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);

    try {
      await act(async () =>
        root.render(
          <MemoryRouter>
            <HandoffSettingsPanel />
          </MemoryRouter>,
        ),
      );

      const topologyCard = container.querySelector('[data-testid="handoff-topology-card"]');
      expect(topologyCard?.getAttribute('data-ready')).toBe('true');
      expect(topologyCard?.textContent).toContain('Dual-Process (Decisions S1 + LLM)');
      expect(topologyCard?.textContent).toContain(uiText('handoff.topology.ready'));
      expect(topologyCard?.textContent).toContain('No Image or Live visual model is configured.');

      assertSlotFilteringAndGroups(container);

      // Origin lines show Local / Remote API + Console > Models when inherited
      expect(container.querySelector('[data-testid="handoff-slot-origin-decisions"]')?.textContent).toContain('Local');
      expect(container.querySelector('[data-testid="handoff-slot-origin-decisions"]')?.textContent).toContain('Console > Models');
      expect(container.querySelector('[data-testid="handoff-slot-origin-llm"]')?.textContent).toContain('Remote API');
      expect(container.querySelector('[data-testid="handoff-slot-origin-image"]')?.textContent).toContain('Unconfigured');

      const decisionsSelect = container.querySelector('select[data-slot-select="decisions"]') as HTMLSelectElement;
      expect(decisionsSelect.value).toBe('m-jev');
      await act(async () => {
        setNativeValue(decisionsSelect, 'disabled');
      });

      expect(updatePatches).toHaveLength(1);
      expect(updatePatches[0]?.slots?.decisions).toBe('disabled');
      expect(invalidatedKeys).toContain('handoffRouter.getConfig');
      expect(invalidatedKeys).toContain('handoffRouter.previewTopology');
      expect(syncConfigCalls).toBe(1);
    } finally {
      await act(async () => root.unmount());
      await browser.happyDOM.close();
    }
  });

  it('triggers MCP & TCC probe, renders success and TCC failure diagnostics, and manages protected apps', async () => {
    const browser = setupDom();
    probeResponse = {
      ok: true,
      mode: 'managed_stdio',
      pid: 4321,
      appCount: 14,
      tools: ['list_apps', 'query', 'click'],
    };

    const { createRoot } = await import('react-dom/client');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);

    try {
      await act(async () =>
        root.render(
          <MemoryRouter>
            <HandoffSettingsPanel />
          </MemoryRouter>,
        ),
      );

      const probeButton = [...container.querySelectorAll('button')].find((btn) => btn.textContent?.includes(uiText('handoff.mcp.probeButton')));
      expect(probeButton).toBeDefined();
      await act(async () => probeButton?.click());
      expect(probeCalledCount).toBe(1);

      const probeBox = container.querySelector('[data-testid="handoff-probe-result"]');
      expect(probeBox?.getAttribute('data-ok')).toBe('true');
      expect(probeBox?.textContent).toContain('managed_stdio');
      expect(probeBox?.textContent).toContain('14');
      expect(probeBox?.textContent).toContain('4321');
      expect(probeBox?.textContent).toContain('list_apps');

      // Add a protected bundle ID
      const bundleInput = container.querySelector(`input[placeholder="${uiText('handoff.protectedApps.placeholder')}"]`) as HTMLInputElement;
      expect(bundleInput).not.toBeNull();
      await act(async () => {
        setNativeValue(bundleInput, 'com.example.secretvault');
      });
      const addButton = [...container.querySelectorAll('button')].find((btn) => btn.textContent?.trim() === uiText('handoff.protectedApps.add'));
      await act(async () => addButton?.click());

      expect(updatePatches.at(-1)?.protectedBundleIds).toContain('com.example.secretvault');

      // Update MCP command override and confirmation policy
      const cmdInput = container.querySelector(`input[placeholder="${uiText('handoff.mcp.commandOverridePlaceholder')}"]`) as HTMLInputElement;
      expect(cmdInput).not.toBeNull();
      await act(async () => {
        setNativeValue(cmdInput, 'ocu --verbose');
      });
      const saveCmdBtn = [...container.querySelectorAll('button')].find((btn) => btn.textContent?.trim() === uiText('handoff.mcp.saveOverride'));
      expect(saveCmdBtn).toBeDefined();
      await act(async () => saveCmdBtn?.click());
      expect(updatePatches.at(-1)?.mcpCommandOverride).toBe('ocu --verbose');

      // Verify failure diagnostic renders TCC hint
      probeResponse = {
        ok: false,
        mode: 'managed_stdio',
        pid: null,
        appCount: 0,
        tools: [],
        error: 'Accessibility permission denied',
      };
      await act(async () =>
        root.render(
          <MemoryRouter>
            <HandoffSettingsPanel />
          </MemoryRouter>,
        ),
      );

      const failBox = container.querySelector('[data-testid="handoff-probe-result"]');
      expect(failBox?.getAttribute('data-ok')).toBe('false');
      expect(failBox?.textContent).toContain('Accessibility permission denied');
      expect(failBox?.textContent).toContain(uiText('handoff.mcp.tccHint'));
    } finally {
      await act(async () => root.unmount());
      await browser.happyDOM.close();
    }
  });
});

describe('HandoffSessionsTab', () => {
  it('renders session history with sanitized timeline and switches to app playbooks with custom playbook creation', async () => {
    const browser = setupDom();
    const { createRoot } = await import('react-dom/client');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<HandoffSessionsTab query="" />));

      expect(container.textContent).toContain('Open Calculator');
      expect(container.textContent).toContain('Decisions S1 + LLM');

      const timelineBtn = [...container.querySelectorAll('button')].find((btn) => btn.textContent?.includes(uiText('handoff.sessions.showTimeline')));
      await act(async () => timelineBtn?.click());
      expect(container.textContent).toContain('action_executed');
      expect(container.textContent).not.toContain('SHOULD_NOT_SHOW');

      // Switch to Playbooks subtab
      const playbooksBtn = [...container.querySelectorAll('button')].find((btn) => btn.textContent?.includes('App Playbooks'));
      expect(playbooksBtn).toBeDefined();
      await act(async () => playbooksBtn?.click());

      expect(container.textContent).toContain('Jump to channel or DM');
      expect(container.textContent).toContain('Custom triage shortcut');
      expect(container.textContent).toContain(uiText('handoff.playbooks.source.builtin'));
      expect(container.textContent).toContain(uiText('handoff.playbooks.source.user'));

      // Delete custom playbook (built-in should not expose a delete button)
      const deleteButtons = [...container.querySelectorAll('button[aria-label*="Delete playbook"]')];
      expect(deleteButtons).toHaveLength(1);
      await act(async () => (deleteButtons[0] as HTMLButtonElement).click());
      expect(deletedPlaybookIds).toEqual(['55555555-5555-4555-8555-555555555555']);

      // Open quick "Add playbook" form and submit a new shortcut playbook
      const addToggleBtn = [...container.querySelectorAll('button')].find((btn) => btn.textContent?.includes(uiText('handoff.playbooks.addToggle')));
      expect(addToggleBtn).toBeDefined();
      await act(async () => addToggleBtn?.click());

      const setByPlaceholder = (placeholder: string, value: string) => {
        const input = container.querySelector(`input[placeholder="${placeholder}"]`) as HTMLInputElement | null;
        expect(input).not.toBeNull();
        if (input) setNativeValue(input, value);
      };

      await act(async () => {
        setByPlaceholder('com.tinyspeck.slackmacgap', 'com.apple.Safari');
        setByPlaceholder('Slack', 'Safari');
        setByPlaceholder('Quick switcher', 'New private tab');
        setByPlaceholder('channel, dm, switch', 'tab, new');
        setByPlaceholder('k', 't');
      });

      const form = container.querySelector('form') as HTMLFormElement | null;
      expect(form).not.toBeNull();
      await act(async () => {
        form?.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
      });

      expect(upsertedPlaybooks).toHaveLength(1);
      expect(upsertedPlaybooks[0]).toMatchObject({
        bundleId: 'com.apple.Safari',
        appName: 'Safari',
        intentTitle: 'New private tab',
        keywords: ['tab', 'new'],
        steps: [{ kind: 'press_key', key: 't', modifiers: ['command'] }],
      });
    } finally {
      await act(async () => root.unmount());
      await browser.happyDOM.close();
    }
  });
});
