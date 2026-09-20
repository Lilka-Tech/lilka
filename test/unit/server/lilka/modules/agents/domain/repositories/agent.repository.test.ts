import { describe, expect, it, mock } from 'bun:test';
import { AgentRepositoryAdapter } from '@/server/lilka/agents/outbound/adapters/agent.repository.adapter';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('AgentRepositoryAdapter', () => {
  it('creates tool-call permissions in a transaction when creating an agent', async () => {
    const agent = { id: 'agent-1', name: 'Agent' } as any;
    const agentTransactionRepository = {
      save: mock(async () => agent),
    };
    const permissionTransactionRepository = {
      create: mock((data: unknown) => data),
      save: mock(async (data: unknown) => data),
    };
    const manager = {
      getRepository: mock((entity: { name: string }) => (entity.name === 'AgentEntity' ? agentTransactionRepository : permissionTransactionRepository)),
    };
    const transaction = mock(async (callback: (input: typeof manager) => Promise<unknown>) => callback(manager));
    const agentRepository = {
      findOne: mock(async () => agent),
      save: mock(async () => agent),
    };
    const permissionRepository = {
      manager: { transaction, connection: {} },
    };
    const modelRepository = {
      find: mock(async () => []),
    };
    const acpProviderRepository = {
      find: mock(async () => []),
    };
    const decisionModelRepository = {
      find: mock(async () => []),
    };

    const repository = new AgentRepositoryAdapter(
      agentRepository as any,
      permissionRepository as any,
      modelRepository as any,
      acpProviderRepository as any,
      decisionModelRepository as any,
      createPinoLoggerMock() as any,
    );

    const result = await repository.createAgent({
      name: 'Agent',
      description: 'Agent description',
      toolCallPermissions: [
        { kind: ToolCallPermissionKind.TOOL, toolId: 'tool-1' },
        { kind: ToolCallPermissionKind.MCP, mcpId: 'mcp-1' },
      ] as any,
    });

    expect(result).toBe(agent);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(agentRepository.save).not.toHaveBeenCalled();
    expect(agentTransactionRepository.save).toHaveBeenCalledWith({ name: 'Agent', description: 'Agent description' });
    expect(permissionTransactionRepository.save).toHaveBeenCalledWith([
      { agentId: 'agent-1', kind: ToolCallPermissionKind.TOOL, toolId: 'tool-1', mcpId: null, skillId: null, advisorAgentId: null },
      { agentId: 'agent-1', kind: ToolCallPermissionKind.MCP, toolId: null, mcpId: 'mcp-1', skillId: null, advisorAgentId: null },
    ]);
  });

  it('replaces tool-call permissions in a transaction when updating an agent', async () => {
    const agent = { id: 'agent-1', name: 'Agent' } as any;
    const agentTransactionRepository = {
      update: mock(async () => ({ affected: 1 })),
    };
    const permissionTransactionRepository = {
      create: mock((data: unknown) => data),
      delete: mock(async () => ({ affected: 2 })),
      save: mock(async (data: unknown) => data),
    };
    const manager = {
      getRepository: mock((entity: { name: string }) => (entity.name === 'AgentEntity' ? agentTransactionRepository : permissionTransactionRepository)),
    };
    const transaction = mock(async (callback: (input: typeof manager) => Promise<void>) => callback(manager));
    const agentRepository = {
      findOne: mock(async () => agent),
      update: mock(async () => ({ affected: 1 })),
    };
    const permissionRepository = {
      manager: { transaction, connection: {} },
    };
    const modelRepository = {
      find: mock(async () => []),
    };
    const acpProviderRepository = {
      find: mock(async () => []),
    };
    const decisionModelRepository = {
      find: mock(async () => []),
    };

    const repository = new AgentRepositoryAdapter(
      agentRepository as any,
      permissionRepository as any,
      modelRepository as any,
      acpProviderRepository as any,
      decisionModelRepository as any,
      createPinoLoggerMock() as any,
    );

    const result = await repository.updateAgent('agent-1' as any, {
      name: 'Updated',
      toolCallPermissions: [
        { kind: ToolCallPermissionKind.TOOL, toolId: 'tool-1' },
        { kind: ToolCallPermissionKind.MCP, mcpId: 'mcp-1' },
      ] as any,
    });

    expect(result).toBe(agent);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(agentRepository.update).not.toHaveBeenCalled();
    expect(agentTransactionRepository.update).toHaveBeenCalledWith('agent-1', { name: 'Updated' });
    expect(permissionTransactionRepository.delete).toHaveBeenCalledWith({ agentId: 'agent-1' });
    expect(permissionTransactionRepository.save).toHaveBeenCalledWith([
      { agentId: 'agent-1', kind: ToolCallPermissionKind.TOOL, toolId: 'tool-1', mcpId: null, skillId: null, advisorAgentId: null },
      { agentId: 'agent-1', kind: ToolCallPermissionKind.MCP, toolId: null, mcpId: 'mcp-1', skillId: null, advisorAgentId: null },
    ]);
  });
});
