import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { AgentService } from '@/server/modules/lilka/agents/domain/services/agent.service';
import { createE2EApp, e2eModules } from './setup';

let app: any;
let service: AgentService;

beforeAll(async () => {
  ({ app } = await createE2EApp([
    e2eModules.agents,
    e2eModules.providers,
    e2eModules.models,
    e2eModules.tools,
  ]));
  service = app.get(AgentService);
});

afterAll(async () => {
  await app.close();
});

describe('Agents E2E', () => {
  let agentId: string;

  it('creates an agent', async () => {
    const agent = await service.createAgent({
      name: 'E2E Agent',
      description: 'End-to-end test agent',
      systemPrompt: 'You are helpful',
    });
    expect(agent.id).toBeDefined();
    agentId = agent.id;
  });

  it('queries agents', async () => {
    const agents = await service.queryAgents();
    expect(agents.length).toBeGreaterThanOrEqual(1);
  });

  it('queries agent by id', async () => {
    const found = await service.queryAgentById(agentId);
    expect(found).not.toBeNull();
    expect(found!.name).toBe('E2E Agent');
  });

  it('updates agent', async () => {
    const updated = await service.updateAgent({ id: agentId, name: 'Updated Agent' });
    expect(updated!.name).toBe('Updated Agent');
  });

  it('deletes agent', async () => {
    await service.deleteAgent(agentId);
    const found = await service.queryAgentById(agentId);
    expect(found).toBeNull();
  });
});
