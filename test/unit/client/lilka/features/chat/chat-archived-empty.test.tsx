import { expect, it, mock } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

mock.module('@/client/lilka/layouts/WorkspaceSidebar', () => ({ WorkspaceSidebar: ({ children }: any) => <aside>{children}</aside> }));
const { ChatSidebar } = await import('@/client/lilka/features/chat/components/ChatSidebar');
it('describes archived history without offering active conversation creation', () => {
  const html = renderToStaticMarkup(
    <ChatSidebar archived conversations={[]} activeId={null} onSelect={() => {}} onNewConversation={() => {}} targetIdentity={new Map()} />,
  );
  expect(html).toContain('Nenhuma conversa arquivada');
  expect(html).not.toContain('Nova conversa');
  expect(html).not.toContain('Crie uma conversa');
});
