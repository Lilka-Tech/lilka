import { describe, expect, it } from 'bun:test';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

function createAgentRepositoryMock() {
  return {
    findAllAgents: async () => [],
    findByProjectId: async () => [],
    createAgent: async (data: any) => ({ id: 'agent-1', ...data }),
  } as any;
}

const capabilityPermissionsMock = { assertSelectable: async () => undefined } as any;

describe('CreateAgentUseCase', () => {
  it('rejects a duplicate name in the same project ignoring case and surrounding spaces', async () => {
    const repository = createAgentRepositoryMock();
    repository.findByProjectId = async () => [{ id: 'agent-2', name: 'Reviewer', scopeProjectId: 'project-1' }];
    const useCase = new CreateAgentUseCase(createPinoLoggerMock() as any, repository, capabilityPermissionsMock);

    await expect(useCase.execute({ name: ' reviewer ', scopeProjectId: 'project-1' } as any)).rejects.toThrow(/already exists/i);
  });

  it('keeps systemPrompt untouched for non-ACP agents', async () => {
    const useCase = new CreateAgentUseCase(createPinoLoggerMock() as any, createAgentRepositoryMock(), capabilityPermissionsMock);

    const agent = await useCase.execute({ name: 'Internal', description: 'desc', systemPrompt: 'be nice' } as any);

    expect(agent.systemPrompt).toBe('be nice');
    expect(agent.type).toBeUndefined();
  });

  it('keeps systemPrompt for ACP agents instead of zeroing it out', async () => {
    const useCase = new CreateAgentUseCase(createPinoLoggerMock() as any, createAgentRepositoryMock(), capabilityPermissionsMock);

    const agent = await useCase.execute({
      name: 'ACP Agent',
      description: 'desc',
      type: AgentType.ACP,
      acpCommand: 'codex-acp',
      systemPrompt: 'This is injected as a preamble',
      modelId: 'model-1',
      fallbackModelIds: ['model-2'],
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
      modelId: 'model-1',
    } as any);

    expect(agent.type).toBe(AgentType.ACP);
    expect(agent.model).toBeNull();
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
});
