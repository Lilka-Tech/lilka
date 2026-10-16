import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf-8');

describe('chat archive navigation', () => {
  it('keeps only Todas and Por agente above the footer archive entry', () => {
    const source = read('src/client/lilka/features/chat/components/ChatContextNav/ChatContextNav.tsx');
    expect(source).toContain("uiText('components.all.8a3c34')");
    expect(source).toContain("uiText('chat.by.agent.17de87')");
    expect(source).toContain('footer={');
    expect(source).toContain("uiText('components.archived.5b73be')");
    expect(source).not.toContain("label: 'Fixadas'");
    expect(source).not.toContain("label: 'Recentes'");
  });

  it('filters archived conversations and exposes archive and restore actions', () => {
    const page = read('src/client/lilka/features/chat/ChatPage.tsx');
    const sidebar = read('src/client/lilka/features/chat/components/ChatSidebar/ChatSidebar.tsx');
    expect(page).toContain('conversation.archived');
    expect(page).toMatch(/archived:\s*action === ["']archive["']/);
    expect(sidebar).toContain("action: conversation.archived ? 'unarchive' : 'archive'");
  });

  it('groups the Por agente aside by agent and orders conversations by update date', () => {
    const sidebar = read('src/client/lilka/features/chat/components/ChatSidebar/ChatSidebar.tsx');
    const page = read('src/client/lilka/features/chat/ChatPage.tsx');
    expect(sidebar).toContain('bucketConversationsByAgent');
    expect(sidebar).toContain('toDate(right.updatedAt).getTime() - toDate(left.updatedAt).getTime()');
    // The chat index is wired to the by-agent category. Accept either the JSX
    // attribute form (`groupByAgent={...}`) or the shared `listProps` object
    // form (`groupByAgent: ...`) introduced when the list body was extracted so
    // it can also render in the right work side panel (inverted laterality).
    expect(page).toMatch(/groupByAgent[=:]\s*\{?\s*chatCategory === ["']by-agent["']/);
  });
});
