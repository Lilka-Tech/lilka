import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { AgentService } from '@/server/modules/lilka/agents/domain/services/agent.service';
import { ModelService } from '@/server/modules/lilka/models/domain/services/model.service';
import { ProviderService } from '@/server/modules/lilka/providers/domain/services/provider.service';
import { createTestApp, modules } from '../setup';

let app: any;
let service: AgentService;
let providerId: string;
let modelId: string;

beforeAll(async () => {
  ({ app } = await createTestApp([
    modules.agents,
    modules.providers,
    modules.models,
    modules.tools,
  ]));
  service = app.get(AgentService);

  const providerService = app.get(ProviderService);
  const modelService = app.get(ModelService);

  const provider = await providerService.createProvider({
    name: 'TestProvider',
    baseUrl: 'https://api.test.com',
  });
  providerId = provider.id;
  const model = await modelService.createModel({ providerId, name: 'test-model' });
  modelId = model.id;
});

afterAll(async () => {
  await app.close();
});

describe('AgentService integration', () => {
  let agentId: string;

  it('creates an agent', async () => {
    const agent = await service.createAgent({
      name: 'TestAgent',
      description: 'A test agent',
      systemPrompt: 'You are a helper',
    });
    expect(agent.id).toBeDefined();
    expect(agent.name).toBe('TestAgent');
    agentId = agent.id;
  });

  it('queries agents', async () => {
    const agents = await service.queryAgents();
    expect(agents.length).toBeGreaterThanOrEqual(1);
  });

  it('queries agent by id with relations', async () => {
    const found = await service.queryAgentById(agentId);
    expect(found).not.toBeNull();
    expect(found!.name).toBe('TestAgent');
  });

  it('updates an agent', async () => {
    const updated = await service.updateAgent({ id: agentId, name: 'UpdatedAgent' });
    expect(updated).not.toBeNull();
    expect(updated!.name).toBe('UpdatedAgent');
  });

  it('deletes an agent', async () => {
    await service.deleteAgent(agentId);
    const found = await service.queryAgentById(agentId);
    expect(found).toBeNull();
  });
});
