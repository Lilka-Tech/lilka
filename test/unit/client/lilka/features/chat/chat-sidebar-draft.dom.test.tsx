import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { AppModeProvider } from '@/client/lilka/contexts/AppModeContext';
import { WorkspaceChromeProvider } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { ChatSidebar, LOCAL_DRAFT_CONVERSATION_ID } from '@/client/lilka/features/chat/components/ChatSidebar';
import type { ConversationListItemResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';

it('renders the local draft chat immediately in the conversation list before any message is sent', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const host = browser.document.createElement('div');
  browser.document.body.append(host);
  const root = createRoot(host as unknown as HTMLElement);

  const now = new Date();
  const conversations: ConversationListItemResponse[] = [
    {
      id: LOCAL_DRAFT_CONVERSATION_ID,
      title: 'Nova conversa',
      projectId: null,
      targetType: 'agent',
      targetId: 'agent-1',
      parentConversationId: null,
      parentHistoryAccess: false,
      isSubagent: false,
      userControlled: false,
      isArchived: false,
      createdAt: now,
      updatedAt: now,
      messageCount: 0,
      lastMessagePreview: null,
    },
    {
      id: '11111111-1111-4111-8111-111111111101',
      title: 'Existing conversation',
      projectId: null,
      targetType: 'agent',
      targetId: 'agent-1',
      parentConversationId: null,
      parentHistoryAccess: false,
      isSubagent: false,
      userControlled: false,
      isArchived: false,
      createdAt: new Date(now.getTime() - 60_000),
      updatedAt: new Date(now.getTime() - 60_000),
      messageCount: 4,
      lastMessagePreview: 'Done.',
    },
  ];

  const selected: string[] = [];
  await act(async () =>
    root.render(
      <AppModeProvider>
        <WorkspaceChromeProvider>
          <ChatSidebar
            conversations={conversations}
            activeId={LOCAL_DRAFT_CONVERSATION_ID}
            onSelect={(id) => selected.push(id)}
            targetIdentity={new Map([['agent-1', { name: 'LilkAgent' }]])}
          />
        </WorkspaceChromeProvider>
      </AppModeProvider>,
    ),
  );

  expect(host.textContent).toContain('Nova conversa');
  expect(host.textContent).toContain('Existing conversation');

  // Verify draft row appears BEFORE the existing conversation in the list
  const text = host.textContent ?? '';
  expect(text.indexOf('Nova conversa')).toBeLessThan(text.indexOf('Existing conversation'));

  await act(async () => root.unmount());
  await browser.happyDOM.close();
});
