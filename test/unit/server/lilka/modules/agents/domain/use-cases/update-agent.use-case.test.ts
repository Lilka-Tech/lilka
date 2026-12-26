import { describe, expect, it, mock } from 'bun:test';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

function createAgentRepositoryMock(currentAgent: any) {
  return {
    findAllAgents: async () => [currentAgent],
    findByProjectId: async () => [currentAgent],
    findAgentById: async () => currentAgent,
    updateAgent: async (_id: string, data: any) => ({ ...currentAgent, ...data }),
  } as any;
}

describe('UpdateAgentUseCase', () => {
  it('protects native identity before writes while backend changes preserve system ownership', async () => {
    const current = { id: 'native', name: 'Operational Memory Curator', type: AgentType.SYSTEM, scopeType: AgentScopeType.GLOBAL, scopeProjectId: null };
    const repository = createAgentRepositoryMock(current);
    repository.updateAgent = mock(async (_id: string, data: any) => ({ ...current, ...data }));
    const useCase = new UpdateAgentUseCase(createPinoLoggerMock() as any, repository);
    for (const patch of [{ name: 'Renamed' }, { type: AgentType.INTERNAL }, { scopeType: AgentScopeType.PROJECT }, { scopeProjectId: 'other' }]) {
      await expect(useCase.execute('native' as any, patch as any)).rejects.toThrow('identidade');
    }
    expect(repository.updateAgent).not.toHaveBeenCalled();
    const updated = await useCase.execute('native' as any, { executionSequence: [{ type: 'model', id: '10000000-0000-4000-8000-000000000011' }] } as any);
    expect(updated.type).toBe(AgentType.SYSTEM);
    expect(updated.name).toBe(current.name);
    expect(updated.executionSequence).toEqual([{ type: 'model', id: '10000000-0000-4000-8000-000000000011' }]);
    const migrated = await useCase.execute('native' as any, { name: 'Migrated native' }, { nativeIdentityMigration: true });
    expect(migrated.name).toBe('Migrated native');
  });

  it('rejects a custom agent claiming a native identity', async () => {
    const repository = createAgentRepositoryMock({ id: 'custom', name: 'Custom', type: AgentType.INTERNAL });
    repository.updateAgent = mock(async () => ({}));
    const useCase = new UpdateAgentUseCase(createPinoLoggerMock() as any, repository);
    for (const patch of [{ name: ' assistente geral ' }, { type: AgentType.SYSTEM }])
      await expect(useCase.execute('custom' as any, patch as any)).rejects.toThrow('reservados');
    expect(repository.updateAgent).not.toHaveBeenCalled();
  });

  it('allows removing unavailable tools without revalidating unchanged associations', async () => {
    const permissions = ['disabled-a', 'disabled-b'].map((toolId) => ({ kind: ToolCallPermissionKind.TOOL, toolId }));
    const current = { id: 'agent-1', scopeType: AgentScopeType.PROJECT, scopeProjectId: 'project-a', toolCallPermissions: permissions };
    const policy = {
      assertSelectable: mock(async (candidates: any[]) => {
        if (candidates?.length) throw new Error('Tool is unavailable');
      }),
    };
    const useCase = new UpdateAgentUseCase(createPinoLoggerMock() as any, createAgentRepositoryMock(current), policy as any);
    const updated = await useCase.execute('agent-1' as any, { toolCallPermissions: [permissions[1]] } as any);
    expect(updated.toolCallPermissions).toEqual([permissions[1]]);
    await expect(
      useCase.execute('agent-1' as any, { toolCallPermissions: [...permissions, { kind: ToolCallPermissionKind.TOOL, toolId: 'disabled-new' }] } as any),
    ).rejects.toThrow('Tool is unavailable');
    expect(policy.assertSelectable.mock.calls[1][0]).toEqual([{ kind: ToolCallPermissionKind.TOOL, toolId: 'disabled-new' }]);
  });

  it.each([
    [{ scopeProjectId: 'project-b' }, 'project-b'],
    [{ scopeType: AgentScopeType.GLOBAL }, null],
    [{ scopeProjectId: null }, null],
  ])('revalidates retained tools against the actual target scope %j', async (change, targetProject) => {
    const permissions = [{ kind: ToolCallPermissionKind.TOOL, toolId: 'project-a-tool' }];
    const current = { id: 'agent-1', scopeType: AgentScopeType.PROJECT, scopeProjectId: 'project-a', toolCallPermissions: permissions };
    const repository = createAgentRepositoryMock(current);
    repository.updateAgent = mock(async () => current);
    const policy = {
      assertSelectable: mock(async (candidates: any[], projectId: any) => {
        if (candidates?.length && projectId !== 'project-a') throw new Error('Tool belongs to another project');
      }),
    };
    const useCase = new UpdateAgentUseCase(createPinoLoggerMock() as any, repository, policy as any);
    await expect(useCase.execute('agent-1' as any, change as any)).rejects.toThrow('Tool belongs to another project');
    expect(policy.assertSelectable).toHaveBeenCalledWith(permissions, targetProject);
    expect(repository.updateAgent).not.toHaveBeenCalled();
  });

  it('rejects renaming to an existing name in the same project', async () => {
    const current = { id: 'agent-1', name: 'Writer', scopeProjectId: 'project-1' };
    const repository = createAgentRepositoryMock(current);
    repository.findByProjectId = async () => [current, { id: 'agent-2', name: 'Reviewer', scopeProjectId: 'project-1' }];
    const useCase = new UpdateAgentUseCase(createPinoLoggerMock() as any, repository);

    await expect(useCase.execute('agent-1' as any, { name: 'REVIEWER' } as any)).rejects.toThrow(/already exists/i);
  });

  it('rejects an advisor permission whose target belongs to another project', async () => {
    const current = { id: 'agent-1', scopeType: AgentScopeType.PROJECT, scopeProjectId: 'project-a', toolCallPermissions: [] };
    const repository = createAgentRepositoryMock(current);
    repository.findAgentById = async (id: string) =>
      id === 'foreign-advisor' ? { id: 'foreign-advisor', name: 'Foreign', scopeProjectId: 'project-b' } : current;
    repository.updateAgent = mock(async () => current);
    const useCase = new UpdateAgentUseCase(createPinoLoggerMock() as any, repository);
    await expect(useCase.execute('agent-1' as any, { toolCallPermissions: [{ kind: 'advisor', advisorAgentId: 'foreign-advisor' }] } as any)).rejects.toThrow(
      'project',
    );
    expect(repository.updateAgent).not.toHaveBeenCalled();
  });

  it('rejects an agent granting itself as its own advisor', async () => {
    const current = { id: 'agent-1', scopeType: AgentScopeType.PROJECT, scopeProjectId: 'project-a', toolCallPermissions: [] };
    const repository = createAgentRepositoryMock(current);
    repository.updateAgent = mock(async () => current);
    const useCase = new UpdateAgentUseCase(createPinoLoggerMock() as any, repository);
    await expect(useCase.execute('agent-1' as any, { toolCallPermissions: [{ kind: 'advisor', advisorAgentId: 'agent-1' }] } as any)).rejects.toThrow('itself');
    expect(repository.updateAgent).not.toHaveBeenCalled();
  });

  it('rejects a global advisor for a project agent (same-project only)', async () => {
    const current = { id: 'agent-1', scopeType: AgentScopeType.PROJECT, scopeProjectId: 'project-a', toolCallPermissions: [] };
    const repository = createAgentRepositoryMock(current);
    repository.findAgentById = async (id: string) => (id === 'global-advisor' ? { id: 'global-advisor', name: 'Global', scopeProjectId: null } : current);
    repository.updateAgent = mock(async (_id: string, data: any) => ({ ...current, ...data }));
    const useCase = new UpdateAgentUseCase(createPinoLoggerMock() as any, repository);
    await expect(useCase.execute('agent-1' as any, { toolCallPermissions: [{ kind: 'advisor', advisorAgentId: 'global-advisor' }] } as any)).rejects.toThrow(
      'project',
    );
    expect(repository.updateAgent).not.toHaveBeenCalled();
  });

  it('keeps systemPrompt untouched for non-ACP agents', async () => {
    const useCase = new UpdateAgentUseCase(
      createPinoLoggerMock() as any,
      createAgentRepositoryMock({ id: 'agent-1', type: AgentType.INTERNAL, acpCommand: null }),
    );

    const agent = await useCase.execute('agent-1' as any, { systemPrompt: 'be nice' } as any);

    expect(agent.systemPrompt).toBe('be nice');
  });

  it('keeps systemPrompt when an agent becomes ACP instead of zeroing it out and clears prior model fallback state', async () => {
    const useCase = new UpdateAgentUseCase(
      createPinoLoggerMock() as any,
      createAgentRepositoryMock({
        id: 'agent-1',
        type: AgentType.INTERNAL,
        acpCommand: null,
        model: { id: '10000000-0000-4000-8000-000000000011' },
        fallbackModelIds: ['10000000-0000-4000-8000-000000000012'],
      }),
    );

    const agent = await useCase.execute(
      'agent-1' as any,
      {
        type: AgentType.ACP,
        acpCommand: 'external-agent',
        systemPrompt: 'ACP preamble prompt',
      } as any,
    );

    expect(agent.type).toBe(AgentType.ACP);
    expect(agent.systemPrompt).toBe('ACP preamble prompt');
    expect(agent.model).toBeNull();
    expect(agent.fallbackModelIds).toEqual([]);
  });

  it('allows standalone single ACP update and rejects any fallback involving ACP', async () => {
    const repository = createAgentRepositoryMock({ id: 'agent-1', type: AgentType.INTERNAL, acpCommand: null });
    const useCase = new UpdateAgentUseCase(createPinoLoggerMock() as any, repository);

    const standalone = await useCase.execute(
      'agent-1' as any,
      {
        executionSequence: [{ type: 'acp', id: '10000000-0000-4000-8000-000000000020' }],
      } as any,
    );
    expect(standalone.type).toBe(AgentType.ACP);
    expect(standalone.executionSequence).toEqual([{ type: 'acp', id: '10000000-0000-4000-8000-000000000020' }]);

    for (const badSequence of [
      [
        { type: 'acp', id: '10000000-0000-4000-8000-000000000020' },
        { type: 'model', id: '10000000-0000-4000-8000-000000000011' },
      ],
      [
        { type: 'acp', id: '10000000-0000-4000-8000-000000000020' },
        { type: 'acp', id: '10000000-0000-4000-8000-000000000021' },
      ],
      [
        { type: 'model', id: '10000000-0000-4000-8000-000000000011' },
        { type: 'acp', id: '10000000-0000-4000-8000-000000000020' },
      ],
    ]) {
      await expect(useCase.execute('agent-1' as any, { executionSequence: badSequence } as any)).rejects.toThrow(/não suportam fallback/i);
    }

    await expect(
      useCase.execute(
        'agent-1' as any,
        {
          acpProviderId: '10000000-0000-4000-8000-000000000020',
          modelId: '10000000-0000-4000-8000-000000000011',
        } as any,
      ),
    ).rejects.toThrow(/não suportam fallback/i);
  });

  it('treats an already-ACP agent as ACP even when the update payload omits type/acpCommand', async () => {
    const useCase = new UpdateAgentUseCase(
      createPinoLoggerMock() as any,
      createAgentRepositoryMock({ id: 'agent-1', type: AgentType.ACP, acpCommand: 'codex-acp' }),
    );

    const inputPermissions = [{ kind: ToolCallPermissionKind.TOOL, toolId: 'tool-1' }];
    const agent = await useCase.execute('agent-1' as any, { name: 'Renamed', toolCallPermissions: inputPermissions } as any);

    expect(agent.type).toBe(AgentType.ACP);
    expect(agent.toolCallPermissions).toEqual(inputPermissions);
  });

  it('does NOT filter toolCallPermissions for ACP agents — ACP is an execution backend, not a tool boundary', async () => {
    const useCase = new UpdateAgentUseCase(
      createPinoLoggerMock() as any,
      createAgentRepositoryMock({ id: 'agent-1', type: AgentType.ACP, acpCommand: 'codex-acp' }),
    );

    const agent = await useCase.execute(
      'agent-1' as any,
      {
        toolCallPermissions: [
          { kind: ToolCallPermissionKind.TOOL, toolId: 'tool-1' },
          { kind: ToolCallPermissionKind.MCP, mcpId: 'mcp-1' },
        ],
      } as any,
    );

    expect(agent.toolCallPermissions).toEqual([
      { kind: ToolCallPermissionKind.TOOL, toolId: 'tool-1' },
      { kind: ToolCallPermissionKind.MCP, mcpId: 'mcp-1' },
    ]);
  });

  it('preserves ACP_DIRECT as a locked single-engine agent and rejects fallbacks or switching backends', async () => {
    const acpId = '11111111-1111-4111-8111-111111111111' as any;
    const otherAcpId = '22222222-2222-4222-8222-222222222222' as any;
    const modelId = '33333333-3333-4333-8333-333333333333' as any;
    const current = {
      id: 'agent-direct-1',
      name: 'Cursor',
      type: AgentType.ACP_DIRECT,
      managedAcpProviderId: acpId,
      acpProvider: { id: acpId },
      executionSequence: [{ type: 'acp', id: acpId }],
    };
    const useCase = new UpdateAgentUseCase(createPinoLoggerMock() as any, createAgentRepositoryMock(current));

    await expect(
      useCase.execute(
        'agent-direct-1' as any,
        {
          executionSequence: [
            { type: 'acp', id: acpId },
            { type: 'model', id: modelId },
          ],
        } as any,
      ),
    ).rejects.toThrow(/ACP/);

    await expect(
      useCase.execute(
        'agent-direct-1' as any,
        {
          executionSequence: [{ type: 'acp', id: otherAcpId }],
        } as any,
      ),
    ).rejects.toThrow(/ACP/);

    const updated = await useCase.execute(
      'agent-direct-1' as any,
      {
        executionSequence: [{ type: 'acp', id: acpId }],
      } as any,
    );
    expect(updated.type).toBe(AgentType.ACP_DIRECT);
  });

  it('persists acpOptions updates (the ACP-own dynamic option choices) untouched', async () => {
    const useCase = new UpdateAgentUseCase(
      createPinoLoggerMock() as any,
      createAgentRepositoryMock({ id: 'agent-1', type: AgentType.ACP, acpCommand: 'codex-acp' }),
    );

    const agent = await useCase.execute('agent-1' as any, { acpOptions: { model: 'gpt-5', mode: 'plan' } } as any);

    expect(agent.acpOptions).toEqual({ model: 'gpt-5', mode: 'plan' });
  });

  it('atomically clears stale Knowledge bindings when the project scope changes', async () => {
    const current = { id: 'agent-1', name: 'Agent', scopeType: AgentScopeType.PROJECT, scopeProjectId: 'project-a', knowledgeLabIds: ['lab-a'] };
    const repository = createAgentRepositoryMock(current);
    const replaceWithScope = mock(async () => undefined);
    const bindings = { validate: mock(async () => []), replaceWithScope, replace: mock() };
    const useCase = new UpdateAgentUseCase(createPinoLoggerMock() as any, repository, undefined as never, bindings as never);

    await useCase.execute('agent-1' as any, { scopeProjectId: 'project-b' } as any);

    expect(bindings.validate).toHaveBeenCalledWith('project-b', [], AgentScopeType.PROJECT);
    expect(replaceWithScope).toHaveBeenCalledWith('agent-1', 'project-b', AgentScopeType.PROJECT, []);
  });

  it('rejects an invalid cross-project binding before mutating the agent', async () => {
    const current = { id: 'agent-1', name: 'Agent', scopeType: AgentScopeType.PROJECT, scopeProjectId: 'project-a', knowledgeLabIds: [] };
    const repository = createAgentRepositoryMock(current);
    repository.updateAgent = mock(async () => current);
    const bindings = {
      validate: mock(async () => {
        throw new Error('Every Knowledge Lab must be active and exist in the agent project');
      }),
    };
    const useCase = new UpdateAgentUseCase(createPinoLoggerMock() as any, repository, undefined as never, bindings as never);

    await expect(useCase.execute('agent-1' as any, { knowledgeLabIds: ['lab-other'] } as any)).rejects.toThrow(/agent project/);
    expect(repository.updateAgent).not.toHaveBeenCalled();
  });

  it('preserves Knowledge bindings when only the unchanged scope type is submitted', async () => {
    const current = { id: 'agent-1', name: 'Agent', scopeType: AgentScopeType.PROJECT, scopeProjectId: 'project-a', knowledgeLabIds: ['lab-a'] };
    const repository = createAgentRepositoryMock(current);
    const bindings = { validate: mock(async () => []), replaceWithScope: mock(), replace: mock() };
    const useCase = new UpdateAgentUseCase(createPinoLoggerMock() as any, repository, undefined as never, bindings as never);

    await useCase.execute('agent-1' as any, { scopeType: AgentScopeType.PROJECT });

    expect(bindings.replaceWithScope).not.toHaveBeenCalled();
    expect(bindings.replace).not.toHaveBeenCalled();
  });
});

it('validates project skills against a legacy project identity despite the global DB default', async () => {
  const current = { id: 'qa', scopeType: AgentScopeType.GLOBAL, scopeProjectId: 'project-b', toolCallPermissions: [] };
  const repository = createAgentRepositoryMock(current);
  repository.updateAgent = mock(async (_id: string, data: any) => ({ ...current, ...data }));
  const policy = {
    assertSelectable: mock(async (permissions: any[], projectId: string | null) => {
      for (const permission of permissions ?? []) {
        if (permission.kind === ToolCallPermissionKind.SKILL && permission.skillId !== `skill-${projectId}`)
          throw new Error('Skill belongs to another project');
      }
    }),
  };
  const useCase = new UpdateAgentUseCase(createPinoLoggerMock() as any, repository, policy as any);
  const own = { kind: ToolCallPermissionKind.SKILL, skillId: 'skill-project-b' };
  await useCase.execute('qa' as any, { toolCallPermissions: [own] } as any);
  expect(policy.assertSelectable).toHaveBeenCalledWith([own], 'project-b');
  expect(repository.updateAgent).toHaveBeenCalledTimes(1);
  await expect(
    useCase.execute('qa' as any, { toolCallPermissions: [{ kind: ToolCallPermissionKind.SKILL, skillId: 'skill-project-a' }] } as any),
  ).rejects.toThrow('another project');
  await expect(useCase.execute('qa' as any, { scopeType: AgentScopeType.GLOBAL, toolCallPermissions: [own] } as any)).rejects.toThrow('another project');
  expect(repository.updateAgent).toHaveBeenCalledTimes(1);
});
