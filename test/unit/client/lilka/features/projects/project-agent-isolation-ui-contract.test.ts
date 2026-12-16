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

  it('queries the project boundary in both Harness resource lists and editor', () => {
    const agents = read('src/client/lilka/features/projects/harness/sections/HarnessAgentsContent.tsx');
    const agencies = read('src/client/lilka/features/projects/harness/sections/HarnessAgenciesContent.tsx');
    const importDialog = read('src/client/lilka/features/workshop/WorkshopImportDialog.tsx');
    const editor = read('src/client/lilka/features/workshop/editors/agents/AgentEditorShell.tsx');

    expect(agents).toContain('agentRouter.queryAgentsByProject.useQuery({ projectId }');
    expect(agencies).toContain('lineRouter.queryLinesByProject.useQuery({ projectId }');
    expect(agents).toContain('WorkshopImportDialog');
    expect(agencies).toContain('WorkshopImportDialog');
    expect(importDialog).toContain('agentRouter.queryAgents.useQuery');
    expect(importDialog).toContain('copyAgentToProject.useMutation');
    expect(importDialog).toContain('copyAgencyToProject.useMutation');
    expect(editor).toContain('agentRouter.queryAgentsByProject.useQuery({ projectId }');
  });
});
