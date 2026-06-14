import { describe, expect, it } from 'bun:test';
import { MigrateAgentBindingsUseCase } from '@/server/lilka/project-capabilities/domain/use-cases/migrate-agent-bindings.use-case';
import { AgentCapabilityBindingSourceKind } from '@/server/shared/enums/capabilities/agent-capability-binding-source-kind.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';

describe('MigrateAgentBindingsUseCase', () => {
  it('migrates legacy agent_skills and MCP permissions into capability bindings', async () => {
    const replaced: Array<{ agentId: string; bindings: Array<Record<string, unknown>> }> = [];
    const useCase = new MigrateAgentBindingsUseCase(
      { info: () => {} } as any,
      {
        query: async (sql: string, params?: unknown[]) => {
          if (sql.includes('agent_skills')) {
            return [
              { agentId: 'agent-1', skillId: 'skill-1' },
              { agentId: 'agent-1', skillId: 'skill-2' },
            ];
          }
          if (sql.startsWith('DELETE')) {
            return { changes: 1 };
          }
          return [{ id: 'perm-1', agentId: 'agent-1', mcpId: 'mcp-1' }];
        },
      } as any,
      {
        hasAnyBindings: async () => false,
        replaceBindings: async (agentId: string, bindings: Array<Record<string, unknown>>) => {
          replaced.push({ agentId, bindings });
          return bindings.map((binding, index) => ({ id: `binding-${index + 1}`, agentId, ...binding }));
        },
      } as any,
    );

    const result = await useCase.execute();

    expect(result.migratedAgents).toBe(1);
    expect(result.migratedBindings).toBe(3);
    expect(result.removedMcpPermissions).toBe(1);
    expect(replaced[0].bindings).toEqual([
      { sourceKind: AgentCapabilityBindingSourceKind.LOCAL_SKILL, localSkillId: 'skill-1' },
      { sourceKind: AgentCapabilityBindingSourceKind.LOCAL_SKILL, localSkillId: 'skill-2' },
      { sourceKind: AgentCapabilityBindingSourceKind.LOCAL_MCP, localMcpId: 'mcp-1' },
    ]);
  });

  it('skips migration when bindings already exist', async () => {
    const useCase = new MigrateAgentBindingsUseCase(
      { info: () => {} } as any,
      {
        query: async () => {
          throw new Error('should not query');
        },
      } as any,
      { hasAnyBindings: async () => true, replaceBindings: async () => [] } as any,
    );

    const result = await useCase.execute();

    expect(result).toEqual({ migratedAgents: 0, migratedBindings: 0, removedMcpPermissions: 0 });
  });
});
