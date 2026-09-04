import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

function read(path: string): string {
  return readFileSync(path, 'utf8');
}

describe('project agent isolation UI contract', () => {
  it('shows only linked agents in project chat, without global built-in exceptions', () => {
    const chatPage = read('src/client/lilka/features/chat/ChatPage.tsx');

    expect(chatPage).toContain('return projectScope.linkedAgents as ChatAgent[];');
    expect(chatPage).not.toContain('const builtInAgents = globalAgents.filter');
  });

  it('queries the project boundary in both Workshop explorer and editor', () => {
    const explorer = read('src/client/lilka/features/workshop/WorkshopExplorer.tsx');
    const importDialog = read('src/client/lilka/features/workshop/WorkshopImportDialog.tsx');
    const editor = read('src/client/lilka/features/workshop/editors/agents/AgentEditorShell.tsx');

    expect(explorer).toContain('agentRouter.queryAgentsByProject.useQuery({ projectId }');
    expect(explorer).toContain('agencyRouter.queryAgenciesByProject.useQuery({ projectId }');
    expect(explorer).toContain('WorkshopImportDialog');
    expect(importDialog).toContain('agentRouter.queryAgents.useQuery');
    expect(importDialog).toContain('copyAgentToProject.useMutation');
    expect(importDialog).toContain('copyAgencyToProject.useMutation');
    expect(editor).toContain('agentRouter.queryAgentsByProject.useQuery({ projectId }');
  });
});
