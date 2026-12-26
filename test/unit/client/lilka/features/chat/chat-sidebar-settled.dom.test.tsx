import { describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import type { ConversationListItemResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';

mock.module('@/client/lilka/layouts/WorkspaceSidebar', () => ({
  WorkspaceSidebar: ({ children }: { children: unknown }) => <aside>{children as never}</aside>,
}));

function makeConversation(id: string, title: string, settled = false): ConversationListItemResponse {
  const now = new Date();
  return {
    id,
    title,
    kind: 'agent',
    surface: 'chat',
    targetId: 'agent-1',
    targetName: 'Lilkagent',
    projectId: null,
    settled,
    createdAt: now,
    updatedAt: now,
  };
}

describe('ChatSidebar settled conversations', () => {
  it('hides settled conversations by default, exposes hover settle/unsettle actions, and toggles settled view when settleEnabled is true', async () => {
    const browser = new Window();
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      navigator: browser.navigator,
      HTMLElement: browser.HTMLElement,
      Node: browser.Node,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    const { createRoot } = await import('react-dom/client');
    const { ChatSidebar } = await import('@/client/lilka/features/chat/components/ChatSidebar/ChatSidebar');

    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    const actions: Array<{ id: string; action: string }> = [];

    const conversations = [makeConversation('active-1', 'Active Thread', false), makeConversation('settled-1', 'Finished Thread', true)];

    try {
      await act(async () => {
        root.render(
          <ChatSidebar
            conversations={conversations}
            activeId="active-1"
            targetIdentity={new Map()}
            settleEnabled
            onSelect={() => {}}
            onConversationAction={(id, action) => actions.push({ id, action })}
          />,
        );
      });

      // Default view hides settled threads and shows the discreet toggle with count 1.
      expect(container.textContent).toContain('Active Thread');
      expect(container.textContent).not.toContain('Finished Thread');

      const settleButton = container.querySelector<HTMLButtonElement>('[data-settle-action="settle"]');
      expect(settleButton).not.toBeNull();
      await act(async () => {
        settleButton?.click();
      });
      expect(actions).toEqual([{ id: 'active-1', action: 'settle' }]);

      // Toggle into settled view.
      const toggle = container.querySelector<HTMLButtonElement>('[data-settled-toggle="true"]');
      expect(toggle).not.toBeNull();
      expect(toggle?.textContent).toContain('1');
      await act(async () => {
        toggle?.click();
      });

      expect(container.querySelector('[data-settled-banner="true"]')).not.toBeNull();
      expect(container.textContent).toContain('Finished Thread');
      expect(container.textContent).not.toContain('Active Thread');

      const unsettleButton = container.querySelector<HTMLButtonElement>('[data-settle-action="unsettle"]');
      expect(unsettleButton).not.toBeNull();
      await act(async () => {
        unsettleButton?.click();
      });
      expect(actions).toEqual([
        { id: 'active-1', action: 'settle' },
        { id: 'settled-1', action: 'unsettle' },
      ]);
    } finally {
      await act(async () => root.unmount());
      container.remove();
      await browser.happyDOM.close();
    }
  });

  it('keeps all conversations visible and hides settle controls when settleEnabled is false', async () => {
    const browser = new Window();
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      navigator: browser.navigator,
      HTMLElement: browser.HTMLElement,
      Node: browser.Node,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    const { createRoot } = await import('react-dom/client');
    const { ChatSidebar } = await import('@/client/lilka/features/chat/components/ChatSidebar/ChatSidebar');

    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <ChatSidebar
            conversations={[makeConversation('active-1', 'Active Thread', false), makeConversation('settled-1', 'Finished Thread', true)]}
            activeId="active-1"
            targetIdentity={new Map()}
            onSelect={() => {}}
            onConversationAction={() => {}}
          />,
        );
      });

      expect(container.textContent).toContain('Active Thread');
      expect(container.textContent).toContain('Finished Thread');
      expect(container.querySelector('[data-settle-action]')).toBeNull();
      expect(container.querySelector('[data-settled-toggle="true"]')).toBeNull();
    } finally {
      await act(async () => root.unmount());
      container.remove();
      await browser.happyDOM.close();
    }
  });
});
