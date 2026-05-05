import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { DeleteAgentUseCase } from '@/server/lilka/agents/domain/use-cases/delete-agent.use-case';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { CreateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/create-provider.use-case';
import { createTestApp, modules } from '../setup';

let app: any;
let createAgent: CreateAgentUseCase;
let queryAgents: QueryAgentsUseCase;
let queryAgentById: QueryAgentByIdUseCase;
let updateAgent: UpdateAgentUseCase;
let deleteAgent: DeleteAgentUseCase;
let providerId: string;
let _modelId: string;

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
});

afterAll(async () => {
  await app.close();
});

describe('AgentService integration', () => {
  let agentId: string;

  it('creates an agent', async () => {
    const [agent, createErr] = await createAgent.execute({
      name: 'TestAgent',
      description: 'A test agent',
      systemPrompt: 'You are a helper',
    });
    expect(createErr).toBeNull();
    expect(agent!.id).toBeDefined();
    expect(agent!.name).toBe('TestAgent');
    agentId = agent!.id;
  });

  it('queries agents', async () => {
    const agents = await queryAgents.execute();
    expect(agents.length).toBeGreaterThanOrEqual(1);
  });

  it('queries agent by id with relations', async () => {
    const [found, findErr] = await queryAgentById.execute(agentId);
    expect(findErr).toBeNull();
    expect(found).not.toBeNull();
    expect(found!.name).toBe('TestAgent');
  });

  it('updates an agent', async () => {
    const updated = await updateAgent.execute({ id: agentId, name: 'UpdatedAgent' });
    expect(updated).not.toBeNull();
    expect(updated!.name).toBe('UpdatedAgent');
  });

  it('deletes an agent', async () => {
    await deleteAgent.execute(agentId);
    const [found, findErr] = await queryAgentById.execute(agentId);
    expect(findErr).toBeNull();
    expect(found).toBeNull();
  });
});
