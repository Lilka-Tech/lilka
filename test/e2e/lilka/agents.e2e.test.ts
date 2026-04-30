import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { createTRPCClient, httpLink } from '@trpc/client';
import type { AppRouter } from '@/server/shared/trpc/server';
import { createE2EApp, e2eModules } from './setup';

let app: any;
let baseUrl: string;
let trpc: any;

beforeAll(async () => {
  ({ app, baseUrl } = await createE2EApp([e2eModules.agents, e2eModules.providers, e2eModules.models, e2eModules.tools]));

  trpc = createTRPCClient<AppRouter>({
    links: [
      httpLink({
        url: `${baseUrl}/trpc`,
      }),
    ],
  });
});

afterAll(async () => {
  await app.close();
});

describe('Agents E2E (HTTP)', () => {
  let agentId: string;

  it('creates an agent through tRPC HTTP call', async () => {
    const agent = await trpc.agentRouter.createAgent.mutate({
      name: 'E2E HTTP Agent',
      description: 'End-to-end test agent over HTTP',
      systemPrompt: 'You are helpful',
    });
    expect(agent.id).toBeDefined();
    agentId = agent.id;
  });

  it('queries agents through tRPC HTTP call', async () => {
    const agents = await trpc.agentRouter.queryAgents.query();
    expect(agents.length).toBeGreaterThanOrEqual(1);
    expect(agents.some((a: any) => a.id === agentId)).toBe(true);
  });

  it('queries agent by id through tRPC HTTP call', async () => {
    const found = await trpc.agentRouter.queryAgentById.query({ id: agentId });
    expect(found).not.toBeNull();
    expect(found.name).toBe('E2E HTTP Agent');
  });

  it('updates agent through tRPC HTTP call', async () => {
    const updated = await trpc.agentRouter.updateAgent.mutate({ id: agentId, name: 'Updated E2E Agent' });
    expect(updated.name).toBe('Updated E2E Agent');
  });

  it('deletes agent through tRPC HTTP call', async () => {
    await trpc.agentRouter.deleteAgent.mutate({ id: agentId });
    const found = await trpc.agentRouter.queryAgentById.query({ id: agentId });
    expect(found).toBeNull();
  });
});
