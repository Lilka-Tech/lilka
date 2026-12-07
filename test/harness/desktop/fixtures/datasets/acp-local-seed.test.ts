import { expect, it } from 'bun:test';
import { CreateAcpProviderSchema, EnsureAcpWarmSessionSchema } from '@/server/lilka/acps/inbound/dtos/acp-provider.dto';
import { CreateAgentSchema } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { CreateConversationSchema } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import { CreateModelSchema, UpdateModelSchema } from '@/server/lilka/models/inbound/dtos/model.dto';
import { CreateProjectSchema } from '@/server/lilka/projects/inbound/dtos/project.dto';
import { CreateProviderSchema } from '@/server/lilka/providers/inbound/dtos/provider.dto';
import { CustomModelRouterConfigSchema } from '@/server/shared/types/custom-model-router';
import { assertRouterRejectsAcpParticipant, seedAcpLocal } from './acp-local-seed.mjs';
import { fixtureUuid } from './skills-data';

function capture() {
  const calls: any[] = [];
  const mutate = (method: string, schema: any) => ({
    mutate: async (input: any) => {
      schema.parse(input);
      calls.push({ method, input });
      return { id: fixtureUuid(method + calls.length) };
    },
  });
  return {
    calls,
    client: {
      projectRouter: { createProject: mutate('project', CreateProjectSchema) },
      acpRouter: { createAcpProvider: mutate('acp', CreateAcpProviderSchema) },
      providerRouter: {
        createProvider: mutate('provider', CreateProviderSchema),
      },
      modelRouter: {
        createModel: mutate('model', CreateModelSchema),
        saveCustomModel: {
          mutate: async (input: any) => {
            CustomModelRouterConfigSchema.parse(input.routerConfig);
            throw Error('Unexpected accepted schema');
          },
        },
      },
      agentRouter: { createAgent: mutate('agent', CreateAgentSchema) },
      conversationRouter: {
        createConversation: mutate('conversation', CreateConversationSchema),
      },
    },
  };
}
it('normal DTOs accept ACP and concrete-model fallback seeds with all injections disabled', async () => {
  const { calls, client } = capture();
  const seed = await seedAcpLocal({
    client,
    workspace: '/private/fixture',
    fixture: { command: '/absolute/bun', args: ['/absolute/entry.mjs'] },
    modelFixture: { baseUrl: 'http://127.0.0.1:12345/v1' },
  });
  expect(calls.map((x) => x.method)).toEqual(['project', 'acp', 'provider', 'model', 'agent', 'conversation']);
  expect(calls[4].input.executionSequence).toEqual([
    { type: 'acp', id: seed.providerId },
    { type: 'model', id: seed.modelId },
  ]);
  expect(EnsureAcpWarmSessionSchema.parse(seed.scope(seed.conversationId))).toEqual({
    projectId: seed.projectId,
    conversationId: seed.conversationId,
    agentId: seed.agentId,
    workspaceCwd: '/private/fixture',
  });
  expect(calls[3].input.contextWindow).toBe(32768);
  expect(calls[4].input.injectUserMemory).toBe(false);
  expect(calls[4].input.injectProjectMemory).toBe(false);
});
it('external model URL fails before mutations', async () => {
  const { calls, client } = capture();
  await expect(
    seedAcpLocal({
      client,
      workspace: '/private/fixture',
      fixture: { command: '/absolute/bun', args: [] },
      modelFixture: { baseUrl: 'https://outside.invalid/v1' },
    }),
  ).rejects.toThrow('LOOPBACK');
  expect(calls).toHaveLength(0);
});
it('Router ACP negative uses actual model-only schema and proves zero fixture dispatch', async () => {
  const { client } = capture();
  const events: any[] = [];
  expect(
    await assertRouterRejectsAcpParticipant({
      client,
      providerId: fixtureUuid('acp'),
      modelId: fixtureUuid('model'),
      fixtureEvents: events,
    }),
  ).toMatchObject({ status: 'passed', dispatched: 0 });
});
it('Router negative ignores late cleanup metadata but rejects every new provider-work identity', async () => {
  const providerId = fixtureUuid('acp'),
    modelId = fixtureUuid('model');
  for (const event of [
    { type: 'exit', pid: 42, code: 0 },
    { type: 'signal', pid: 42, signal: 'SIGTERM' },
    { type: 'request', pid: 42, method: 'session/close', id: 90 },
  ]) {
    const events: any[] = [{ type: 'ready', pid: 42, role: 'agent' }];
    const client = {
      modelRouter: {
        saveCustomModel: {
          mutate: async (input: any) => {
            events.push(event);
            CustomModelRouterConfigSchema.parse(input.routerConfig);
          },
        },
      },
    };
    expect(
      await assertRouterRejectsAcpParticipant({
        client,
        providerId,
        modelId,
        fixtureEvents: events,
      }),
    ).toMatchObject({ status: 'passed', dispatched: 0 });
  }
  for (const event of [
    { type: 'ready', pid: 43, role: 'agent' },
    ...['initialize', 'authenticate', 'session/new', 'session/prompt'].map((method) => ({ type: 'request', pid: 42, method, id: 91 })),
    { type: 'turn-request', pid: 42, token: 'new' },
  ]) {
    const events: any[] = [{ type: 'ready', pid: 42, role: 'agent' }];
    const client = {
      modelRouter: {
        saveCustomModel: {
          mutate: async (input: any) => {
            events.push(event);
            CustomModelRouterConfigSchema.parse(input.routerConfig);
          },
        },
      },
    };
    await expect(
      assertRouterRejectsAcpParticipant({
        client,
        providerId,
        modelId,
        fixtureEvents: events,
      }),
    ).rejects.toThrow('ROUTER_ACP_NEGATIVE_CONTRACT_FAILED');
  }
});

it('large mixed context is admitted in CREATE payload, never an unsupported empty UPDATE', async () => {
  const { client, calls } = capture();
  await seedAcpLocal({
    client,
    workspace: '/private/fixture',
    fixture: { command: '/absolute/bun', args: [] },
    modelFixture: { baseUrl: 'http://127.0.0.1:12345/v1' },
    modelContextWindow: 262144,
  });
  const input = calls.find((call) => call.method === 'model').input;
  expect(CreateModelSchema.parse(input)).toEqual(input);
  expect(input.contextWindow).toBe(262144);
  const legacy = UpdateModelSchema.parse({ id: fixtureUuid('model'), contextWindow: 262144 });
  expect(Object.keys(legacy)).toEqual(['id']);
  expect(calls.map((call) => call.method)).toEqual(['project', 'acp', 'provider', 'model', 'agent', 'conversation']);
  for (const modelContextWindow of [0, -1, NaN, Infinity, 1.5]) {
    const invalid = capture();
    await expect(
      seedAcpLocal({ client: invalid.client, workspace: '/private/fixture', fixture: { command: '/absolute/bun', args: [] }, modelContextWindow }),
    ).rejects.toThrow('CONTEXT_WINDOW_INVALID');
    expect(invalid.calls).toHaveLength(0);
  }
});
