import { describe, expect, it } from 'bun:test';
import { AgentTools } from '@/server/lilka/tools/outbound/tools/lilka/agent.tools';
import { WorkspaceToolsMappers } from '@/server/lilka/tools/outbound/tools/workspace-mappers';

describe('get_agent', () => {
  it('requires project ownership and omits ACP secrets', async () => {
    const definitions = new Map<string, any>();
    const agent = {
      id: 'agent',
      name: 'Agent',
      scopeProjectId: 'project',
      systemPrompt: 'Instruction',
      acpEnv: 'PRIVATE=secret',
      acpProvider: { credential: 'private' },
      toolCallPermissions: [],
    };
    new AgentTools(
      { register: (name: string, definition: any) => definitions.set(name, definition) } as any,
      {} as any,
      { execute: async () => agent } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      new WorkspaceToolsMappers(),
    ).registerAll();
    const execute = definitions.get('get_agent').execute;
    await expect(execute({ id: 'agent' })).rejects.toThrow('active project');
    await expect(execute({ id: 'agent', __activeProjectId: 'foreign' })).rejects.toThrow('does not belong');
    const result = await execute({ id: 'agent', __activeProjectId: 'project' });
    expect(result.systemPrompt).toBe('Instruction');
    expect(JSON.stringify(result)).not.toContain('PRIVATE');
    expect(JSON.stringify(result)).not.toContain('private');
  });
});
