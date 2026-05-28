import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import type { AgentResponse } from '@/server/lilka/agents/inbound/response-dtos/agent.response-dto';
import { AgentRouter } from '@/server/lilka/agents/inbound/routers/agent.router';
import { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { CreateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/create-provider.use-case';
import { createTestApp, modules } from '../setup';

let app: any;
let agentRouter: AgentRouter;
let providerId: string;
let _modelId: string;
let mcpId: string;

beforeAll(async () => {
  ({ app } = await createTestApp([modules.agents, modules.providers, modules.models, modules.tools]));
  agentRouter = app.get(AgentRouter);

  const createProvider = app.get(CreateProviderUseCase);
  const createModelUc = app.get(CreateModelUseCase);

  const provider = await createProvider.execute({
    name: 'TestProvider',
    baseUrl: 'https://api.test.com',
  });
  providerId = provider.id;
  const model = await createModelUc.execute({ providerId, name: 'test-model' });
  _modelId = model.id;

  const dataSource = app.get(DataSource);
  const mcp = await dataSource.getRepository(McpEntity).save(
    dataSource.getRepository(McpEntity).create({
      name: 'Router MCP',
      transport: 'stdio',
      command: 'node',
      args: ['server.js'],
    }),
  );
  mcpId = mcp.id;
});

afterAll(async () => {
  await app.close();
});

describe('AgentRouter integration', () => {
  let agentId: string;

  it('creates an agent through router', async () => {
    const agent = await agentRouter.createAgent({
      name: 'RouterAgent',
      description: 'Created through router',
      systemPrompt: 'You are a router helper',
    });
    expect(agent.id).toBeDefined();
    expect(agent.name).toBe('RouterAgent');
    agentId = agent.id;
  });

  it('queries agents through router', async () => {
    const agents = await agentRouter.queryAgents();
    expect(agents.length).toBeGreaterThanOrEqual(1);
    expect(agents.some((a) => a.id === agentId)).toBe(true);
  });

  it('queries agent by id through router', async () => {
    const found = await agentRouter.queryAgentById({ id: agentId });
    expect(found).not.toBeNull();
    expect(found!.name).toBe('RouterAgent');
  });

  it('updates an agent through router', async () => {
    const updated = await agentRouter.updateAgent({ id: agentId, name: 'UpdatedRouterAgent' });
    expect(updated).not.toBeNull();
    expect(updated!.name).toBe('UpdatedRouterAgent');
  });

  it('persists MCP permissions through router', async () => {
    const agent = (await agentRouter.createAgent({
      name: 'McpRouterAgent',
      description: 'Created with MCP permissions',
      systemPrompt: 'You are a helper with MCP access',
      mcpPermissions: [{ mcpId }],
    })) as AgentResponse;
    expect(agent.mcpPermissions?.map((permission) => permission.mcpId)).toContain(mcpId);

    const updated = (await agentRouter.updateAgent({ id: agent.id, mcpPermissions: [] })) as AgentResponse | null;
    expect(updated?.mcpPermissions ?? []).toHaveLength(0);
  });

  it('deletes an agent through router', async () => {
    await agentRouter.deleteAgent({ id: agentId });
    const found = await agentRouter.queryAgentById({ id: agentId });
    expect(found).toBeNull();
  });
});
