import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { AgentRouter } from '@/server/lilka/agents/inbound/routers/agent.router';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { ProviderService } from '@/server/lilka/providers/domain/services/provider.service';
import { createTestApp, modules } from '../setup';

let app: any;
let agentRouter: AgentRouter;
let providerId: string;
let _modelId: string;

beforeAll(async () => {
  ({ app } = await createTestApp([modules.agents, modules.providers, modules.models, modules.tools]));
  agentRouter = app.get(AgentRouter);

  const providerService = app.get(ProviderService);
  const createModelUc = app.get(CreateModelUseCase);

  const provider = await providerService.createProvider({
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

  it('deletes an agent through router', async () => {
    await agentRouter.deleteAgent({ id: agentId });
    const found = await agentRouter.queryAgentById({ id: agentId });
    expect(found).toBeNull();
  });
});
