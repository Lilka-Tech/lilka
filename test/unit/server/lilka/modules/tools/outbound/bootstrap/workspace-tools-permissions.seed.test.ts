import { describe, expect, it } from 'bun:test';
import { WorkspaceToolsPermissionsSeed } from '@/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';

const tools = [
  { id: 'tool-file-read', name: 'file_read', group: 'filesystem' },
  { id: 'tool-file-write', name: 'file_write', group: 'filesystem' },
  { id: 'tool-memory-write', name: 'publish_memory_candidates', group: 'workspace' },
];

function setup(agents: { id: string; name: string; type?: AgentType; scopeProjectId?: string | null }[]) {
  const grants: { agentId: string; toolId: string }[] = [];
  const seed = new WorkspaceToolsPermissionsSeed(
    { execute: async () => agents } as never,
    { findOne: async () => null, delete: async () => undefined } as never,
    {
      execute: async (input: { agentId: string; toolId: string }) => {
        grants.push(input);
        return input;
      },
    } as never,
    { execute: async ({ name }: { name: string }) => tools.filter((tool) => tool.name === name) } as never,
    { values: () => tools } as never,
  );
  return { seed, grants };
}

describe('WorkspaceToolsPermissionsSeed', () => {
  it('grants workspace tools to the global lilkagent without memory-write tools', async () => {
    const { seed, grants } = setup([{ id: 'global-agent', name: 'lilkagent', type: AgentType.INTERNAL, scopeProjectId: null }]);
    await seed.seedPermissions();

    const toolIds = grants.filter((grant) => grant.agentId === 'global-agent').map((grant) => grant.toolId);
    expect(toolIds).toContain('tool-file-read');
    expect(toolIds).toContain('tool-file-write');
    expect(toolIds).not.toContain('tool-memory-write');
  });

  it('does not grant tools to an unrelated agent', async () => {
    const { seed, grants } = setup([{ id: 'other-agent', name: 'Custom reviewer', type: AgentType.INTERNAL, scopeProjectId: null }]);
    await seed.seedPermissions();
    expect(grants).toEqual([]);
  });
});
