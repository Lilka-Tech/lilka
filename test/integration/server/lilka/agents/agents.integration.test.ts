import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { DeleteAgentUseCase } from '@/server/lilka/agents/domain/use-cases/delete-agent.use-case';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { CreateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/create-provider.use-case';
import { CreateToolUseCase } from '@/server/lilka/tools/domain/use-cases/create-tool.use-case';
import { CreateToolGroupUseCase } from '@/server/lilka/tools/domain/use-cases/create-tool-group.use-case';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { createTestApp, modules } from '../setup';

let app: any;
let createAgent: CreateAgentUseCase;
let queryAgents: QueryAgentsUseCase;
let queryAgentById: QueryAgentByIdUseCase;
let updateAgent: UpdateAgentUseCase;
let deleteAgent: DeleteAgentUseCase;
let providerId: any;
let _modelId: any;
let _fallbackModelId: any;

beforeAll(async () => {
  ({ app } = await createTestApp([modules.agents, modules.providers, modules.models, modules.tools]));
  createAgent = app.get(CreateAgentUseCase);
  queryAgents = app.get(QueryAgentsUseCase);
  queryAgentById = app.get(QueryAgentByIdUseCase);
  updateAgent = app.get(UpdateAgentUseCase);
  deleteAgent = app.get(DeleteAgentUseCase);

  const createProvider = app.get(CreateProviderUseCase);
  const createModelUc = app.get(CreateModelUseCase);

  const provider = await createProvider.execute({
    name: 'TestProvider',
    baseUrl: 'https://api.test.com',
  });
  providerId = provider.id;
  const model = await createModelUc.execute({ providerId, name: 'test-model' });
  _modelId = model.id;
  const fallbackModel = await createModelUc.execute({ providerId, name: 'fallback-test-model' });
  _fallbackModelId = fallbackModel.id;
});

afterAll(async () => {
  await app.close();
});

describe('AgentService integration', () => {
  let agentId: any;

  it('creates an agent', async () => {
    const agent = await createAgent.execute({
      name: 'TestAgent',
      description: 'A test agent',
      systemPrompt: 'You are a helper',
    });
    expect(agent.id).toBeDefined();
    expect(agent.name).toBe('TestAgent');
    agentId = agent.id;
  });

  it('queries agents', async () => {
    const agents = await queryAgents.execute();
    expect(agents.length).toBeGreaterThanOrEqual(1);
  });

  it('queries agent by id with relations', async () => {
    const found = await queryAgentById.execute(agentId);
    expect(found).not.toBeNull();
    expect(found.name).toBe('TestAgent');
  });

  it('updates an agent', async () => {
    const updated = await updateAgent.execute(agentId, { name: 'UpdatedAgent' });
    expect(updated).not.toBeNull();
    expect(updated.name).toBe('UpdatedAgent');
  });

  it('persists fallback models in priority order', async () => {
    const agent = await createAgent.execute({
      name: 'Fallback Agent',
      description: 'Uses ordered fallback models',
      systemPrompt: 'You are resilient',
      modelId: _modelId,
      fallbackModelIds: [_fallbackModelId],
    } as any);

    expect(agent.model?.id).toBe(_modelId);
    expect(agent.fallbackModelIds).toEqual([_fallbackModelId]);
    expect(agent.fallbackModels?.map((model) => model.id)).toEqual([_fallbackModelId]);

    const updated = await updateAgent.execute(agent.id, {
      fallbackModelIds: [_modelId],
    } as any);

    expect(updated.fallbackModelIds).toEqual([_modelId]);
    expect(updated.fallbackModels?.map((model) => model.id)).toEqual([_modelId]);
  });

  it('does not persist Lilka model configuration for ACP agents but keeps the system prompt', async () => {
    const agent = await createAgent.execute({
      name: 'ACP Agent',
      description: 'External ACP process',
      type: AgentType.ACP,
      acpCommand: 'codex-acp',
      systemPrompt: 'This prompt is injected as a preamble to the ACP agent',
      modelId: _modelId,
      fallbackModelIds: [_fallbackModelId],
    } as any);

    expect(agent.type).toBe(AgentType.ACP);
    expect(agent.acpCommand).toBe('codex-acp');
    expect(agent.systemPrompt).toBe('This prompt is injected as a preamble to the ACP agent');
    expect(agent.model).toBeNull();
    expect(agent.fallbackModelIds).toEqual([]);
    expect(agent.skills ?? []).toEqual([]);
    expect(agent.toolCallPermissions ?? []).toEqual([]);
  });

  it('clears Lilka model configuration when an agent becomes ACP but keeps the system prompt', async () => {
    const agent = await createAgent.execute({
      name: 'Internal Before ACP',
      description: 'Will become external ACP',
      systemPrompt: 'Internal prompt',
      modelId: _modelId,
    } as any);

    expect(agent.model?.id).toBe(_modelId);

    const updated = await updateAgent.execute(agent.id, {
      type: AgentType.ACP,
      acpCommand: 'external-agent',
      systemPrompt: 'ACP preamble prompt',
      modelId: _modelId,
      fallbackModelIds: [_fallbackModelId],
    } as any);

    expect(updated.type).toBe(AgentType.ACP);
    expect(updated.acpCommand).toBe('external-agent');
    expect(updated.systemPrompt).toBe('ACP preamble prompt');
    expect(updated.model).toBeNull();
    expect(updated.fallbackModelIds).toEqual([]);
    expect(updated.skills ?? []).toEqual([]);
    expect(updated.toolCallPermissions ?? []).toEqual([]);
  });

  it('keeps filesystem/git/run_shell TOOL permissions but strips other generic TOOL permissions for ACP agents', async () => {
    const createToolGroup = app.get(CreateToolGroupUseCase);
    const createTool = app.get(CreateToolUseCase);

    const filesystemGroup = await createToolGroup.execute({ name: 'Filesystem Test', slug: 'filesystem', description: 'fs' });
    const genericGroup = await createToolGroup.execute({ name: 'Generic Test', slug: 'generic-test', description: 'generic' });

    const filesystemTool = await createTool.execute({
      name: 'acp_test_file_read',
      description: 'test',
      source: 'internal',
      parametersSchema: {},
      groupId: filesystemGroup.id,
    });
    const runShellTool = await createTool.execute({
      name: 'run_shell',
      description: 'test',
      source: 'internal',
      parametersSchema: {},
      groupId: genericGroup.id,
    });
    const genericTool = await createTool.execute({
      name: 'acp_test_generic_tool',
      description: 'test',
      source: 'internal',
      parametersSchema: {},
      groupId: genericGroup.id,
    });

    const agent = await createAgent.execute({
      name: 'ACP Agent With Tools',
      description: 'External ACP process with tool permissions',
      type: AgentType.ACP,
      acpCommand: 'codex-acp',
      toolCallPermissions: [
        { kind: 'tool', toolId: filesystemTool.id },
        { kind: 'tool', toolId: runShellTool.id },
        { kind: 'tool', toolId: genericTool.id },
      ],
    } as any);

    const keptToolIds = (agent.toolCallPermissions ?? []).filter((p: any) => p.kind === 'tool').map((p: any) => p.toolId);
    expect(keptToolIds).toContain(filesystemTool.id);
    expect(keptToolIds).toContain(runShellTool.id);
    expect(keptToolIds).not.toContain(genericTool.id);
  });

  it('deletes an agent', async () => {
    await deleteAgent.execute(agentId);
    await expect(queryAgentById.execute(agentId)).rejects.toThrow();
  });
});
