import { describe, expect, it, mock } from 'bun:test';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

function createAgentRepositoryMock() {
  return {
    findAllAgents: async () => [],
    findByProjectId: async () => [],
    createAgent: async (data: any) => ({ id: 'agent-1', ...data }),
    findAgentById: async () => ({ id: 'agent-1' }),
    deleteAgent: async () => undefined,
  } as any;
}

const capabilityPermissionsMock = { assertSelectable: async () => undefined } as any;

describe('CreateAgentUseCase', () => {
  it('reserves native creation for explicit bootstrap calls', async () => {
    const repository = createAgentRepositoryMock();
    repository.createAgent = mock(async (data: any) => ({ id: 'native', ...data }));
    const useCase = new CreateAgentUseCase(createPinoLoggerMock() as any, repository, capabilityPermissionsMock);
    for (const input of [{ name: 'Assistente Geral' }, { name: 'Fake system', type: AgentType.SYSTEM }])
      await expect(useCase.execute(input as any)).rejects.toThrow('reservados');
    expect(repository.createAgent).not.toHaveBeenCalled();
    expect((await useCase.execute({ name: 'Native', type: AgentType.SYSTEM }, { nativeIdentityMigration: true })).type).toBe(AgentType.SYSTEM);
  });

  it('rejects a duplicate name in the same project ignoring case and surrounding spaces and includes the conflicting id', async () => {
    const repository = createAgentRepositoryMock();
    repository.findByProjectId = async () => [{ id: 'agent-2', name: 'Reviewer', scopeProjectId: 'project-1' }];
    const useCase = new CreateAgentUseCase(createPinoLoggerMock() as any, repository, capabilityPermissionsMock);

    await expect(useCase.execute({ name: ' reviewer ', scopeProjectId: 'project-1' } as any)).rejects.toThrow(/already exists.*agent-2/i);
  });

  it('keeps systemPrompt untouched for non-ACP agents', async () => {
    const useCase = new CreateAgentUseCase(createPinoLoggerMock() as any, createAgentRepositoryMock(), capabilityPermissionsMock);

    const agent = await useCase.execute({ name: 'Internal', description: 'desc', systemPrompt: 'be nice' } as any);

    expect(agent.systemPrompt).toBe('be nice');
    expect(agent.type).toBeUndefined();
  });

  it('allows creating an agent without description', async () => {
    const useCase = new CreateAgentUseCase(createPinoLoggerMock() as any, createAgentRepositoryMock(), capabilityPermissionsMock);

    const agent = await useCase.execute({ name: 'No description agent' } as any);

    expect(agent.description).toBe('');
  });

  it('keeps systemPrompt for ACP agents instead of zeroing it out', async () => {
    const useCase = new CreateAgentUseCase(createPinoLoggerMock() as any, createAgentRepositoryMock(), capabilityPermissionsMock);

    const agent = await useCase.execute({
      name: 'ACP Agent',
      description: 'desc',
      type: AgentType.ACP,
      acpCommand: 'codex-acp',
      systemPrompt: 'This is injected as a preamble',
    } as any);

    expect(agent.type).toBe(AgentType.ACP);
    expect(agent.systemPrompt).toBe('This is injected as a preamble');
    expect(agent.model).toBeNull();
    expect(agent.fallbackModelIds).toEqual([]);
  });

  it('does NOT filter toolCallPermissions for ACP agents — ACP is an execution backend, not a tool boundary', async () => {
    const useCase = new CreateAgentUseCase(createPinoLoggerMock() as any, createAgentRepositoryMock(), capabilityPermissionsMock);

    const inputPermissions = [
      { kind: ToolCallPermissionKind.TOOL, toolId: 'tool-1' },
      { kind: ToolCallPermissionKind.MCP, mcpId: 'mcp-1' },
      { kind: ToolCallPermissionKind.SKILL, skillId: 'skill-1' },
    ];

    const agent = await useCase.execute({
      name: 'ACP Agent',
      description: 'desc',
      type: AgentType.ACP,
      acpCommand: 'codex-acp',
      toolCallPermissions: inputPermissions,
    } as any);

    expect(agent.toolCallPermissions).toEqual(inputPermissions);
  });

  it('treats an agent with an acpCommand set but internal type as ACP for normalization purposes', async () => {
    const useCase = new CreateAgentUseCase(createPinoLoggerMock() as any, createAgentRepositoryMock(), capabilityPermissionsMock);

    const agent = await useCase.execute({
      name: 'Implicit ACP',
      description: 'desc',
      acpCommand: 'some-cli',
    } as any);

    expect(agent.type).toBe(AgentType.ACP);
    expect(agent.model).toBeNull();
  });

  it('allows standalone single ACP executionSequence and rejects any fallback involving ACP', async () => {
    const useCase = new CreateAgentUseCase(createPinoLoggerMock() as any, createAgentRepositoryMock(), capabilityPermissionsMock);

    const standalone = await useCase.execute({
      name: 'Standalone ACP',
      executionSequence: [{ type: 'acp', id: '00000000-0000-4000-8000-000000000010' }],
    } as any);
    expect(standalone.type).toBe(AgentType.ACP);
    expect(standalone.executionSequence).toEqual([{ type: 'acp', id: '00000000-0000-4000-8000-000000000010' }]);

    for (const badSequence of [
      [
        { type: 'acp', id: '00000000-0000-4000-8000-000000000010' },
        { type: 'model', id: '00000000-0000-4000-8000-000000000011' },
      ],
      [
        { type: 'acp', id: '00000000-0000-4000-8000-000000000010' },
        { type: 'acp', id: '00000000-0000-4000-8000-000000000012' },
      ],
      [
        { type: 'model', id: '00000000-0000-4000-8000-000000000011' },
        { type: 'acp', id: '00000000-0000-4000-8000-000000000010' },
      ],
    ]) {
      await expect(useCase.execute({ name: 'Bad ACP fallback', executionSequence: badSequence } as any)).rejects.toThrow(/não suportam fallback/i);
    }

    await expect(
      useCase.execute({
        name: 'Mixed legacy ACP',
        acpCommand: 'codex-acp',
        modelId: '00000000-0000-4000-8000-000000000011',
      } as any),
    ).rejects.toThrow(/não suportam fallback/i);
  });

  it('persists acpOptions (the ACP-own dynamic option choices) untouched', async () => {
    const useCase = new CreateAgentUseCase(createPinoLoggerMock() as any, createAgentRepositoryMock(), capabilityPermissionsMock);

    const agent = await useCase.execute({
      name: 'ACP Agent',
      description: 'desc',
      type: AgentType.ACP,
      acpCommand: 'codex-acp',
      acpOptions: { model: 'gpt-5', mode: 'plan' },
    } as any);

    expect(agent.acpOptions).toEqual({ model: 'gpt-5', mode: 'plan' });
  });

  it('validates and persists Knowledge bindings for a project agent', async () => {
    const repository = createAgentRepositoryMock();
    const bindings = { validate: mock(async () => ['lab-1']), replace: mock(async () => undefined) };
    const useCase = new CreateAgentUseCase(createPinoLoggerMock() as any, repository, capabilityPermissionsMock, undefined, bindings as never);

    await useCase.execute({
      name: 'Knowledge agent',
      scopeType: AgentScopeType.PROJECT,
      scopeProjectId: 'project-1',
      knowledgeLabIds: ['lab-1'],
    } as any);

    expect(bindings.validate).toHaveBeenCalledWith('project-1', ['lab-1'], AgentScopeType.PROJECT);
    expect(bindings.replace).toHaveBeenCalledTimes(1);
  });

  it('does not create a global agent with Knowledge bindings', async () => {
    const repository = createAgentRepositoryMock();
    repository.createAgent = mock(repository.createAgent);
    const bindings = {
      validate: mock(async () => {
        throw new Error('Knowledge Labs can only be bound to project-scoped agents');
      }),
    };
    const useCase = new CreateAgentUseCase(createPinoLoggerMock() as any, repository, capabilityPermissionsMock, undefined, bindings as never);

    await expect(useCase.execute({ name: 'Global', scopeType: AgentScopeType.GLOBAL, knowledgeLabIds: ['lab-1'] } as any)).rejects.toThrow(/project-scoped/);
    expect(repository.createAgent).not.toHaveBeenCalled();
  });
});

it('infers project identity for desktop creates while preserving explicit global identity', async () => {
  const useCase = new CreateAgentUseCase(createPinoLoggerMock() as any, createAgentRepositoryMock(), capabilityPermissionsMock);
  expect((await useCase.execute({ name: 'QA project', scopeProjectId: 'project-b' } as any)).scopeType).toBe(AgentScopeType.PROJECT);
  expect((await useCase.execute({ name: 'QA global' } as any)).scopeType).toBe(AgentScopeType.GLOBAL);
  expect((await useCase.execute({ name: 'Explicit', scopeType: AgentScopeType.GLOBAL } as any)).scopeType).toBe(AgentScopeType.GLOBAL);
});

it('rejects explicit global plus project identity before validating or writing local skills', async () => {
  const repository = createAgentRepositoryMock();
  repository.createAgent = mock(async (data: any) => ({ id: 'qa', ...data }));
  const policy = { assertSelectable: mock(async () => {}) };
  const useCase = new CreateAgentUseCase(createPinoLoggerMock() as any, repository, policy as any);
  await expect(
    useCase.execute({
      name: 'Invalid',
      scopeType: AgentScopeType.GLOBAL,
      scopeProjectId: 'project-b',
      toolCallPermissions: [{ kind: ToolCallPermissionKind.SKILL, skillId: 'skill-b' }],
    } as any),
  ).rejects.toThrow('global agent');
  expect(repository.createAgent).not.toHaveBeenCalled();
  expect(policy.assertSelectable).not.toHaveBeenCalled();
});
