import { describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

const takeOverCalls: Array<{ conversationId: string }> = [];
let currentConversation: Record<string, unknown> = {
  id: '11111111-1111-4111-8111-111111111202',
  title: 'Subagent: Auditoria de segredos',
  kind: 'agent',
  surface: 'chat',
  parentConversationId: '11111111-1111-4111-8111-111111111101',
  parentHistoryAccess: false,
  isSubagent: true,
  userControlled: false,
  messages: [],
  contextCheckpoints: [],
  transitions: [],
  createdAt: new Date(),
  updatedAt: new Date(),
};

const childRows = [
  {
    id: '11111111-1111-4111-8111-111111111201',
    title: 'Sidechat: Revisão de i18n',
    isSubagent: false,
    userControlled: false,
  },
  {
    id: '11111111-1111-4111-8111-111111111202',
    title: 'Subagent: Auditoria de segredos',
    isSubagent: true,
    userControlled: false,
  },
];

mock.module('@/client/lilka/service', () => ({
  trpcClient: {},
  trpc: {
    useUtils: () => ({
      conversationRouter: {
        queryConversationById: { setData: () => {} },
        querySideChildren: { invalidate: async () => {} },
      },
    }),
    conversationRouter: {
      querySideChildren: { useQuery: () => ({ data: childRows, isLoading: false, error: null }) },
      updateConversation: { useMutation: () => ({ isPending: false, mutateAsync: async () => currentConversation }) },
      setSideChatHistoryAccess: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
      takeOverSubagent: {
        useMutation: (opts?: { onSuccess?: (updated: unknown) => void }) => ({
          isPending: false,
          mutateAsync: async (input: { conversationId: string }) => {
            takeOverCalls.push(input);
            currentConversation = { ...currentConversation, userControlled: true };
            opts?.onSuccess?.(currentConversation);
            return currentConversation;
          },
        }),
      },
    },
  },
}));

mock.module('@/client/lilka/hooks/useConversationStream', () => ({
  useConversationStream: () => ({
    messages: [],
    historyNavigation: { search: '', setSearch: () => {}, pageKey: 'p', older: null, newer: null, isLoading: false, historical: false },
    streaming: null,
    isGenerating: false,
    error: null,
    canContinue: false,
    continueGeneration: async () => {},
    resend: null,
    send: async () => {},
    queue: async () => {},
    cancel: async () => {},
    respondToAcpUserPrompt: async () => {},
  }),
}));

mock.module('@/client/lilka/features/chat/components/MessagesList', () => ({
  MessagesList: () => <div data-testid="mock-messages" />,
}));

mock.module('@/client/lilka/features/chat/components/ChatComposer', () => ({
  ChatComposer: () => <div data-testid="mock-composer">Composer Ready</div>,
}));

mock.module('@/client/lilka/features/projects/views/workAuxiliaryNavigation', () => ({
  useOpenWorkPanel: () => () => {},
}));

describe('Unified sidechat + subagent listing and Take Control flow', () => {
  it('lists sidechats and subagents together with an explicit Subagent badge', async () => {
    const browser = new Window();
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      navigator: browser.navigator,
      HTMLElement: browser.HTMLElement,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    const { createRoot } = await import('react-dom/client');
    const { ThreadAccessPanel } = await import('@/client/lilka/features/projects/views/ThreadAccessPanel');
    const container = document.createElement('div');
    const root = createRoot(container);
    try {
      await act(async () => root.render(<ThreadAccessPanel conversationId="11111111-1111-4111-8111-111111111101" />));
      const toggle = container.querySelector<HTMLButtonElement>('button.lk-thread-children-toggle');
      expect(toggle).not.toBeNull();
      await act(async () => toggle?.click());

      const sidechatBtn = container.querySelector('[data-child-kind="sidechat"]');
      const subagentBtn = container.querySelector('[data-child-kind="subagent"]');
      expect(sidechatBtn?.textContent).toContain('Sidechat: Revisão de i18n');
      expect(subagentBtn?.textContent).toContain('Subagent: Auditoria de segredos');
      expect(subagentBtn?.querySelector('[data-testid="thread-subagent-badge"]')).not.toBeNull();
    } finally {
      await act(async () => root.unmount());
      browser.happyDOM.abort();
    }
  });

  it('shows the Take Control bar for a delegated subagent and unlocks the composer after takeover', async () => {
    takeOverCalls.length = 0;
    currentConversation = { ...currentConversation, userControlled: false };
    const browser = new Window();
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      navigator: browser.navigator,
      HTMLElement: browser.HTMLElement,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    const { createRoot } = await import('react-dom/client');
    const { SubagentPane } = await import('@/client/lilka/features/chat/components/SideChatsDrawer/SubagentPane');
    const container = document.createElement('div');
    const root = createRoot(container);
    try {
      await act(async () => root.render(<SubagentPane conversation={currentConversation as never} agentId="agent-1" active isSubagent />));

      expect(container.querySelector('[data-testid="subagent-origin-badge"]')).not.toBeNull();
      expect(container.querySelector('[data-testid="subagent-takeover-bar"]')).not.toBeNull();
      expect(container.querySelector('[data-testid="mock-composer"]')).toBeNull();

      const btn = container.querySelector<HTMLButtonElement>('[data-testid="subagent-take-control-btn"]');
      expect(btn).not.toBeNull();
      await act(async () => btn?.click());
      expect(takeOverCalls).toEqual([{ conversationId: '11111111-1111-4111-8111-111111111202' }]);

      await act(async () => root.render(<SubagentPane conversation={currentConversation as never} agentId="agent-1" active isSubagent />));
      expect(container.querySelector('[data-testid="subagent-takeover-bar"]')).toBeNull();
      expect(container.querySelector('[data-testid="mock-composer"]')).not.toBeNull();
    } finally {
      await act(async () => root.unmount());
      browser.happyDOM.abort();
    }
  });
});
