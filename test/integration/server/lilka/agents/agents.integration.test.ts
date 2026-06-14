import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { DeleteAgentUseCase } from '@/server/lilka/agents/domain/use-cases/delete-agent.use-case';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { CreateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/create-provider.use-case';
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

  it('does not persist Lilka prompt or model configuration for ACP agents', async () => {
    const agent = await createAgent.execute({
      name: 'ACP Agent',
      description: 'External ACP process',
      type: AgentType.ACP,
      acpCommand: 'codex-acp',
      systemPrompt: 'This prompt belongs to Lilka and should not be applied',
      modelId: _modelId,
      fallbackModelIds: [_fallbackModelId],
    } as any);

    expect(agent.type).toBe(AgentType.ACP);
    expect(agent.acpCommand).toBe('codex-acp');
    expect(agent.systemPrompt).toBeNull();
    expect(agent.model).toBeNull();
    expect(agent.fallbackModelIds).toEqual([]);
    expect(agent.skills ?? []).toEqual([]);
    expect(agent.toolCallPermissions ?? []).toEqual([]);
  });

  it('clears Lilka prompt and model configuration when an agent becomes ACP', async () => {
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
      systemPrompt: 'Ignored ACP prompt',
      modelId: _modelId,
      fallbackModelIds: [_fallbackModelId],
    } as any);

    expect(updated.type).toBe(AgentType.ACP);
    expect(updated.acpCommand).toBe('external-agent');
    expect(updated.systemPrompt).toBeNull();
    expect(updated.model).toBeNull();
    expect(updated.fallbackModelIds).toEqual([]);
    expect(updated.skills ?? []).toEqual([]);
    expect(updated.toolCallPermissions ?? []).toEqual([]);
  });

  it('deletes an agent', async () => {
    await deleteAgent.execute(agentId);
    await expect(queryAgentById.execute(agentId)).rejects.toThrow();
  });
});
