import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

const query = mock(async (_input: { id: string }) => ({ messages: [{ role: 'assistant', lifecycleStatus: 'completed' }] }));
const messagesPage = mock(async () => ({ messages: [{ role: 'assistant', lifecycleStatus: 'completed' }], nextCursor: null }));
mock.module('@/client/lilka/service', () => ({
  trpcClient: {
    conversationRouter: { queryConversationById: { query } },
    messageRouter: { queryConversationMessagesPage: { query: messagesPage } },
  },
}));
const { useUnreadCompletions } = await import('@/client/lilka/features/chat/hooks/useUnreadCompletions');

it('marks confirmed background replies unread, persists them, and clears only when visible', async () => {
  const browser = new Window();
  Object.assign(globalThis, { window: browser, document: browser.document, localStorage: browser.localStorage, IS_REACT_ACT_ENVIRONMENT: true });
  const root = createRoot(document.createElement('div'));
  let unread: ReadonlySet<string> = new Set();
  function Probe({ running, active = 'a', visible = true }: { running: Set<string>; active?: string; visible?: boolean }) {
    unread = useUnreadCompletions(running, active, visible);
    return null;
  }
  const render = async (running: string[], active = 'a', visible = true) => {
    await act(async () => {
      root.render(<Probe running={new Set(running)} active={active} visible={visible} />);
    });
  };
  try {
    await render(['b']);
    await render([]);
    expect(unread.has('b')).toBe(true);
    expect(JSON.parse(localStorage.getItem('lilka:chat:unread-completions:v1')!)).toEqual(['b']);
    await render([], 'b', false);
    expect(unread.has('b')).toBe(true);
    await render([], 'b');
    expect(unread.size).toBe(0);
    await render(['b'], 'b');
    await render([], 'b');
    expect(unread.size).toBe(0);
    messagesPage.mockImplementationOnce(async () => ({ messages: [{ role: 'assistant', lifecycleStatus: 'failed' }], nextCursor: null }));
    await render(['c']);
    await render([]);
    expect(unread.size).toBe(0);
    messagesPage.mockImplementationOnce(async () => ({ messages: [{ role: 'assistant', lifecycleStatus: 'cancelled' }], nextCursor: null }));
    await render(['c']);
    await render([]);
    expect(unread.size).toBe(0);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});
