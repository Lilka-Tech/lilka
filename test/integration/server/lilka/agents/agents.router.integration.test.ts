import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { CreateAgentSchema, UpdateAgentSchema } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { AgentRouter } from '@/server/lilka/agents/inbound/routers/agent.router';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { CreateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/create-provider.use-case';
import { emptyDecisionGraphFallback } from '@/server/shared/types/decision-graph-legacy';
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
  it('does not expose removed Action Surface fields on agent API responses', async () => {
    const created = await agentRouter.createAgent({ name: 'Action Surface API' });
    expect((created as { actionSurface?: unknown }).actionSurface).toBeUndefined();
    expect(((await agentRouter.queryAgentById({ id: created.id })) as { actionSurface?: unknown }).actionSurface).toBeUndefined();
  });

  it('does not expose removed decision graph fields on agent API responses', async () => {
    const created = await agentRouter.createAgent({ name: 'Graph revisions' });
    expect((created as { decisionGraph?: unknown }).decisionGraph).toBeUndefined();
    expect(((await agentRouter.queryAgentById({ id: created.id })) as { decisionGraph?: unknown }).decisionGraph).toBeUndefined();
  });

  it('strips legacy decision graph keys from create/update schemas', async () => {
    const initial = emptyDecisionGraphFallback();
    expect(CreateAgentSchema.safeParse({ name: 'Legacy graph', decisionGraph: initial }).success).toBe(true);
    expect(CreateAgentSchema.parse({ name: 'Legacy graph', decisionGraph: initial })).not.toHaveProperty('decisionGraph');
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
      toolUseMode: 'direct' as any,
      skillUseMode: 'direct' as any,
      mcpUseMode: 'direct' as any,
    });
    expect(updated.toolUseMode).toBe('progressive');
    expect(updated.skillUseMode).toBe('progressive');
    expect(updated.mcpUseMode).toBe('progressive');

    const found = await agentRouter.queryAgentById({ id: agentId });
    expect(found.toolUseMode).toBe('progressive');
    expect(found.skillUseMode).toBe('progressive');
    expect(found.mcpUseMode).toBe('progressive');
  });

  it('deletes an agent through router', async () => {
    await agentRouter.deleteAgent({ id: agentId });
    await expect(agentRouter.queryAgentById({ id: agentId })).rejects.toThrow();
  });
});
