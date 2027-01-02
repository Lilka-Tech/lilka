import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, StrictMode } from 'react';

const capturedWarmCalls: Array<Record<string, unknown>> = [];
let capturedComposerProps: Record<string, unknown> | null = null;
mock.module('@/client/lilka/hooks/useAcpWarmSession', () => ({
  useAcpWarmSession: (options: Record<string, unknown>) => {
    capturedWarmCalls.push(options);
    return { status: 'idle', discovery: null, synchronize: () => {} };
  },
}));
mock.module('@/client/lilka/features/chat/components/ChatComposer', () => ({
  ChatComposer: (props: { disabled?: boolean; generating?: boolean } & Record<string, unknown>) => {
    capturedComposerProps = props;
    return <textarea aria-label="Chat composer" disabled={props.disabled} data-generating={props.generating} />;
  },
}));

it('keeps the composer mounted and the first message visible throughout conversation creation and retries', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    localStorage: browser.localStorage,
    requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
    cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { WorkspaceChromeProvider } = await import('@/client/lilka/contexts/WorkspaceChromeContext');
  const { EmptyState } = await import('@/client/lilka/features/chat/ChatPage');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const render = (pending: boolean) =>
    act(async () =>
      root.render(
        <WorkspaceChromeProvider>
          <EmptyState
            agents={[]}
            selectedAgentId={null}
            onSelectedAgentChange={() => {}}
            onSend={() => {}}
            draftValue=""
            onDraftValueChange={() => {}}
            draftAttachments={[]}
            onDraftAttachmentsChange={() => {}}
            pendingSend={pending ? { text: 'Liste as tools e MCPs disponíveis', attachments: [] } : null}
          />
        </WorkspaceChromeProvider>,
      ),
    );
  try {
    await render(false);
    const composer = container.querySelector('textarea')!;
    await render(true);
    expect(container.querySelector('textarea')).toBe(composer);
    expect(composer.disabled).toBe(true);
    expect(container.textContent).toContain('Liste as tools e MCPs disponíveis');
    await render(true);
    expect(container.querySelector('textarea')).toBe(composer);
    expect(container.textContent).toContain('Liste as tools e MCPs disponíveis');
    await render(false);
    expect(container.querySelector('textarea')).toBe(composer);
    expect(composer.disabled).toBe(false);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    browser.happyDOM.abort();
  }
});

let promptSeenAtConsumption = false;
let history: any[] = [];
const sendInitial = mock(() => new Promise(() => {}));
const queryUtils = {
  conversationRouter: {
    queryConversationById: { invalidate: async () => {}, fetch: async () => ({ messages: history }) },
    queryConversations: { invalidate: async () => {} },
  },
  messageRouter: {
    queryConversationMessagesPage: { reset: async () => {} },
    queryTaskMessagesPage: { reset: async () => {} },
  },
  goalRouter: { queryGoal: { invalidate: async () => {} } },
};
mock.module('@/client/lilka/service', () => ({
  codingAgentsTrpc: { cloudTasks: { subscribeAgencyCloudTasks: { useSubscription: () => ({ data: null, error: null, status: 'idle' }) } } },
  codingAgentsTrpcClient: { cloudTasks: { subscribeAgencyCloudTasks: { subscribe: () => ({ unsubscribe() {} }) } } },
  trpc: {
    useUtils: () => queryUtils,
    goalRouter: {
      queryGoal: { useQuery: () => ({ data: null, isLoading: false, error: null }) },
      updateGoalStatus: { useMutation: () => ({ mutate: () => {}, isPending: false }) },
      clearGoal: { useMutation: () => ({ mutate: () => {}, isPending: false }) },
    },
    agentRouter: { queryAgentById: { useQuery: () => ({ data: { id: 'agent-1', name: 'ACP' }, isLoading: false }) } },
    conversationRouter: {
      queryConversationById: { useQuery: () => ({ data: { kind: 'agent', targetId: 'agent-1', messages: history }, isLoading: history.length === 0 }) },
    },
    lineRouter: { queryLineById: { useQuery: () => ({}) } },
    messageRouter: {
      queryConversationMessagesPage: { useQuery: () => ({ data: { items: [], nextCursor: null }, refetch: async () => {}, isLoading: false }) },
      queryTaskMessagesPage: { useQuery: () => ({ data: { items: [], nextCursor: null }, refetch: async () => {}, isLoading: false }) },
    },
  },
  trpcClient: {
    messageRouter: {
      queryActiveConversationGeneration: { query: async () => null },
      queryLatestConversationGeneration: { query: async () => null },
      startConversationGeneration: { mutate: sendInitial },
    },
  },
  apiTrpc: {},
  apiTrpcClient: {},
  setApiTokenGetter: () => {},
  TRPCProvider: ({ children }: any) => children,
}));
mock.module('@/client/lilka/features/appearance/backgrounds/BackgroundContext', () => ({
  useBackground: () => ({
    reportConversationActivity: () => {},
    setActiveConversation: () => {},
  }),
}));
mock.module('@/client/lilka/features/workspace-files', () => ({ useRootPromptFileCandidates: () => [] }));
mock.module('@/client/lilka/features/chat/components/ClosedRunInput', () => ({ ClosedRunInput: () => null }));

it('shows the initial prompt on the first active-pane render and keeps it visible when server history arrives', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    localStorage: browser.localStorage,
    requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
    cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { WorkspaceChromeProvider } = await import('@/client/lilka/contexts/WorkspaceChromeContext');
  const { ActiveChatPane } = await import('@/client/lilka/features/chat/ChatPage');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const prompt = 'Liste as tools e MCPs disponíveis';
  const render = (consumed = false) =>
    act(async () =>
      root.render(
        <StrictMode>
          <WorkspaceChromeProvider>
            <ActiveChatPane
              conversation={
                {
                  id: 'chat-new',
                  kind: 'agent',
                  surface: 'chat',
                  targetId: 'agent-1',
                  targetName: 'ACP',
                  title: prompt,
                  createdAt: '2026-10-03T00:00:00Z',
                  updatedAt: '2026-10-03T00:00:00Z',
                  pinned: false,
                } as any
              }
              agents={[{ id: 'agent-1', name: 'ACP' }]}
              selectedAgentId="agent-1"
              onSelectedAgentChange={() => {}}
              onToastInfo={() => {}}
              onToastError={() => {}}
              onToastSuccess={() => {}}
              onManageAgent={() => {}}
              updateConversation={{ isPending: false }}
              pendingInitialSend={consumed ? null : { conversationId: 'chat-new', text: prompt }}
              onInitialSendConsumed={() => {
                promptSeenAtConsumption = container.querySelector('[aria-label="User message"]')?.textContent?.includes(prompt) ?? false;
              }}
              draftValue=""
              onDraftValueChange={() => {}}
              draftAttachments={[]}
              onDraftAttachmentsChange={() => {}}
              onClearDraft={() => {}}
            />
          </WorkspaceChromeProvider>
        </StrictMode>,
      ),
    );
  try {
    history = [];
    promptSeenAtConsumption = false;
    sendInitial.mockClear();
    await render();
    expect(promptSeenAtConsumption).toBe(true);
    expect(container.textContent).toContain(prompt);
    expect(sendInitial).toHaveBeenCalledTimes(1);
    await render(true);
    expect(container.querySelector('textarea')?.getAttribute('data-generating')).toBe('true');
    expect(container.querySelector('[aria-label="User message"]')?.textContent).toContain(prompt);
    history = [{ id: 'persisted-user', role: 'user', content: [{ type: 'text', text: prompt }], createdAt: new Date() }];
    await render();
    expect(container.querySelectorAll('[aria-label="User message"]')).toHaveLength(1);
    expect(container.textContent).toContain(prompt);
    expect(sendInitial).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    browser.happyDOM.abort();
  }
});

it('EmptyState exposes draft contextWindow before first message, enables Home ACP warm session, and forwards local draft acpOptions on send', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    localStorage: browser.localStorage,
    requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
    cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { WorkspaceChromeProvider } = await import('@/client/lilka/contexts/WorkspaceChromeContext');
  const { EmptyState } = await import('@/client/lilka/features/chat/ChatPage');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const onSend = mock(async () => {});
  capturedWarmCalls.length = 0;
  capturedComposerProps = null;
  try {
    await act(async () =>
      root.render(
        <WorkspaceChromeProvider>
          <EmptyState
            agents={[
              {
                id: 'home-lilkagent',
                name: 'Lil K-agent',
                acpProvider: { id: 'acp-1', name: 'Claude ACP', command: 'claude-acp' },
                model: { contextWindow: 128_000 },
              },
            ]}
            selectedAgentId="home-lilkagent"
            onSelectedAgentChange={() => {}}
            onSend={onSend}
            draftValue=""
            onDraftValueChange={() => {}}
            draftAttachments={[]}
            onDraftAttachmentsChange={() => {}}
            projectScope={null}
          />
        </WorkspaceChromeProvider>,
      ),
    );
    expect(capturedWarmCalls.at(-1)).toMatchObject({
      projectId: null,
      agentId: 'home-lilkagent',
      enabled: true,
    });
    expect(capturedComposerProps?.acpConversationId).toBeNull();
    expect(capturedComposerProps?.contextWindow).toEqual({
      conversationId: null,
      usage: null,
      fallbackContextWindow: 128_000,
    });

    const persistDraft = capturedComposerProps?.onAcpOptionsPersist as (opts: Record<string, unknown>) => void;
    expect(typeof persistDraft).toBe('function');
    await act(async () => {
      persistDraft({ model: 'sonnet', effort: 'high' });
    });

    const composerOnSend = capturedComposerProps?.onSend as (text: string, attachments: unknown[]) => Promise<void>;
    await act(async () => {
      await composerOnSend('Hello Home', []);
    });
    expect(onSend).toHaveBeenCalledWith('Hello Home', [], { kind: 'agent', id: 'home-lilkagent' }, undefined, { model: 'sonnet', effort: 'high' });
  } finally {
    await act(async () => root.unmount());
    container.remove();
    browser.happyDOM.abort();
  }
});
