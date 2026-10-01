import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { CreateAgentSchema, UpdateAgentSchema } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { AgentRouter } from '@/server/lilka/agents/inbound/routers/agent.router';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { CreateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/create-provider.use-case';
import { createTestApp, modules } from '../setup';

let app: any;
let agentRouter: AgentRouter;
let providerId: any;
let _modelId: any;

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
}, 30_000);

afterAll(async () => {
  await app?.close();
});

describe('AgentRouter integration', () => {
  it('persists Action Surface configuration through create, update and API readback', async () => {
    const created = await agentRouter.createAgent({
      name: 'Action Surface API',
      actionSurface: { maxActions: 8, maxSteps: 10, providerTimeoutMs: 1000, enabledProviders: ['filesystem', 'tools'] },
    });
    expect(created.actionSurface?.maxActions).toBe(8);
    await agentRouter.updateAgent({ id: created.id, actionSurface: { maxActions: 12, maxSteps: 10, providerTimeoutMs: 2000, enabledProviders: ['skills'] } });
    const persisted = await agentRouter.queryAgentById({ id: created.id });
    expect(persisted.actionSurface).toEqual({ maxActions: 12, maxSteps: 10, providerTimeoutMs: 2000, enabledProviders: ['skills'] });
  });

  it('persists graph revisions through create, update, and read', async () => {
    const initial = createSystemOneGraphPreset();
    const created = await agentRouter.createAgent({ name: 'Graph revisions', decisionGraph: initial });
    expect(created.decisionGraph).toEqual(initial);
    const revised = { ...initial, revision: 1, edges: initial.edges.filter((edge) => edge.id !== 'repeat_after_tool') };
    expect((await agentRouter.updateAgent({ id: created.id, decisionGraph: revised })).decisionGraph).toEqual(revised);
    expect((await agentRouter.queryAgentById({ id: created.id })).decisionGraph).toEqual(revised);
  });

  it('rejects invalid graph saves without changing the persisted revision', async () => {
    const initial = createSystemOneGraphPreset();
    const created = await agentRouter.createAgent({ name: 'Graph validation', decisionGraph: initial });
    const invalid = { ...initial, entryNodeId: 'missing' };
    expect(CreateAgentSchema.safeParse({ name: 'Invalid graph', decisionGraph: invalid }).success).toBe(false);
    expect(UpdateAgentSchema.safeParse({ id: created.id, decisionGraph: invalid }).success).toBe(false);
    await expect(agentRouter.updateAgent({ id: created.id, decisionGraph: invalid as any })).rejects.toThrow();
    expect((await agentRouter.queryAgentById({ id: created.id })).decisionGraph).toEqual(initial);
  });
  it('persists default responses through create, update and query while rejecting invalid entries', async () => {
    const id = crypto.randomUUID();
    const original = [{ id, label: 'Não posso', text: 'Não tenho acesso a esse recurso.' }];
    const agent = await agentRouter.createAgent({ name: 'Choice defaults', description: '', defaultResponses: original });
    expect(agent.defaultResponses).toEqual(original);
    const revised = [{ id, label: 'Concluído', text: 'A tarefa foi concluída.' }];
    expect((await agentRouter.updateAgent({ id: agent.id, defaultResponses: revised })).defaultResponses).toEqual(revised);
    expect((await agentRouter.queryAgentById({ id: agent.id })).defaultResponses).toEqual(revised);
    expect(CreateAgentSchema.safeParse({ name: 'Invalid defaults', defaultResponses: [original[0], original[0]] }).success).toBe(false);
    expect(UpdateAgentSchema.safeParse({ id: agent.id, defaultResponses: [{ id, label: 'Long', text: 'x'.repeat(4001) }] }).success).toBe(false);
    expect((await agentRouter.updateAgent({ id: agent.id, defaultResponses: [] })).defaultResponses).toEqual([]);
  });
  let agentId: any;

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

  it('persists capability modes through update and query', async () => {
    const updated = await agentRouter.updateAgent({
      id: agentId,
      toolUseMode: 'progressive' as any,
      skillUseMode: 'progressive' as any,
      mcpUseMode: 'direct' as any,
    });
    expect(updated.toolUseMode).toBe('progressive');
    expect(updated.skillUseMode).toBe('progressive');
    expect(updated.mcpUseMode).toBe('direct');

    const found = await agentRouter.queryAgentById({ id: agentId });
    expect(found.toolUseMode).toBe('progressive');
    expect(found.skillUseMode).toBe('progressive');
    expect(found.mcpUseMode).toBe('direct');
  });

  it('deletes an agent through router', async () => {
    await agentRouter.deleteAgent({ id: agentId });
    await expect(agentRouter.queryAgentById({ id: agentId })).rejects.toThrow();
  });
});
