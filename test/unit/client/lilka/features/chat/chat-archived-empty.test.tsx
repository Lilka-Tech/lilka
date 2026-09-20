import { expect, it, mock } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

mock.module('@/client/lilka/layouts/WorkspaceSidebar', () => ({ WorkspaceSidebar: ({ children }: any) => <aside>{children}</aside> }));
const { ChatSidebar } = await import('@/client/lilka/features/chat/components/ChatSidebar');
it('describes archived history without offering active conversation creation', () => {
  const html = renderToStaticMarkup(
    <ChatSidebar archived conversations={[]} activeId={null} onSelect={() => {}} onNewConversation={() => {}} targetIdentity={new Map()} />,
  );
  expect(html).toContain('No archived conversations');
  expect(html).not.toContain('New conversation');
  expect(html).not.toContain('Create a');
});
