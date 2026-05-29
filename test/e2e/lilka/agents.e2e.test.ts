import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { DeleteAgentUseCase } from '@/server/lilka/agents/domain/use-cases/delete-agent.use-case';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { createE2EApp, e2eModules } from './setup';

let app: any;
let createAgent: CreateAgentUseCase;
let queryAgents: QueryAgentsUseCase;
let queryAgentById: QueryAgentByIdUseCase;
let updateAgent: UpdateAgentUseCase;
let deleteAgent: DeleteAgentUseCase;

beforeAll(async () => {
  ({ app } = await createE2EApp([e2eModules.agents, e2eModules.providers, e2eModules.models, e2eModules.tools]));
  createAgent = app.get(CreateAgentUseCase);
  queryAgents = app.get(QueryAgentsUseCase);
  queryAgentById = app.get(QueryAgentByIdUseCase);
  updateAgent = app.get(UpdateAgentUseCase);
  deleteAgent = app.get(DeleteAgentUseCase);
});

afterAll(async () => {
  await app.close();
});

describe('Agents E2E', () => {
  let agentId: string;

  it('creates an agent', async () => {
    const agent = await createAgent.execute({
      name: 'E2E Agent',
      description: 'End-to-end test agent',
      systemPrompt: 'You are helpful',
    });
    expect(agent.id).toBeDefined();
    agentId = agent.id;
  });

  it('queries agents', async () => {
    const agents = await queryAgents.execute();
    expect(agents.length).toBeGreaterThanOrEqual(1);
    expect(agents.some((a) => a.id === agentId)).toBe(true);
  });

  it('queries agent by id', async () => {
    const found = await queryAgentById.execute(agentId as any);
    expect(found).not.toBeNull();
    expect(found.name).toBe('E2E Agent');
  });

  it('updates agent', async () => {
    const updated = await updateAgent.execute(agentId as any, { name: 'Updated E2E Agent' });
    expect(updated.name).toBe('Updated E2E Agent');
  });

  it('deletes agent', async () => {
    await deleteAgent.execute(agentId as any);
    await expect(queryAgentById.execute(agentId as any)).rejects.toThrow();
  });
});
