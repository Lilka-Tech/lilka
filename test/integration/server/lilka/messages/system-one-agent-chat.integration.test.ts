import { afterEach, describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { AgentRouter } from '@/server/lilka/agents/inbound/routers/agent.router';
import { AgentDecisionGraphMigrationSeed } from '@/server/lilka/agents/outbound/seed/agent-decision-graph-migration.seed';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import { SystemOneChatAdapter } from '@/server/lilka/messages/outbound/adapters/system-one-chat.adapter';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { CreateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/create-provider.use-case';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { createTestApp, modules } from '../setup';

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('System One Agent Tool in normal chat', () => {
  it('creates a System One agent without persisting a configurable graph and preserves legacy graph edits', async () => {
    const { app } = await createTestApp([modules.agents, modules.models, modules.providers, modules.tools]);
    try {
      const provider = await app.get(CreateProviderUseCase).execute({ name: 'System One preset provider', baseUrl: 'https://api.test.com' });
      const model = await app.get(CreateModelUseCase).execute({ providerId: provider.id, name: 'System One preset model', interactionKind: 'choice' });
      const router = app.get(AgentRouter);
      const created = await router.createAgent({ name: 'System One preset agent', modelId: model.id });
      expect(created.decisionGraph).toBeNull();
      expect(created.model?.interactionKind).toBe('choice');
      const empty = { ...createSystemOneGraphPreset(), revision: 1, entryNodeId: null, nodes: [], edges: [] };
      // Legacy persisted graphs remain round-trippable during migration. New agents use
      // runtime Action Surface defaults rather than materializing an editable Workshop graph.
      const updated = await router.updateAgent({ id: created.id, decisionGraph: empty });
      expect(updated.decisionGraph).toEqual(empty);
      expect((await router.queryAgentById({ id: created.id })).decisionGraph).toEqual(empty);
    } finally {
      await app.close();
    }
  });

  it('migrates an old System One Agent once while preserving an intentionally empty graph', async () => {
    const { app } = await createTestApp([modules.agents, modules.models, modules.providers, modules.tools]);
    try {
      const provider = await app.get(CreateProviderUseCase).execute({ name: 'Migration provider', baseUrl: 'https://api.test.com' });
      const model = await app.get(CreateModelUseCase).execute({ providerId: provider.id, name: 'Migration model', interactionKind: 'choice' });
      const router = app.get(AgentRouter);
      const old = await router.createAgent({ name: 'Old System One', modelId: model.id });
      const edited = await router.createAgent({ name: 'Edited System One', modelId: model.id });
      const customized = await router.createAgent({ name: 'Custom System One', modelId: model.id });
      const empty = { ...createSystemOneGraphPreset(), revision: 1, entryNodeId: null, nodes: [], edges: [] };
      const custom = {
        ...createSystemOneGraphPreset(),
        revision: 2,
        edges: createSystemOneGraphPreset().edges.filter((edge) => edge.id !== 'repeat_after_tool'),
      };
      await router.updateAgent({ id: edited.id, decisionGraph: empty });
      await router.updateAgent({ id: customized.id, decisionGraph: custom });
      const db = app.get(DataSource);
      await db.query('UPDATE agent_entity SET decisionGraph = NULL WHERE id = ?', [old.id]);
      await db.query('DELETE FROM lilka_schema_migration WHERE id = ?', ['202609230001-agent-decision-graph']);
      await app.get(AgentDecisionGraphMigrationSeed).onModuleInit();
      expect((await router.queryAgentById({ id: old.id })).decisionGraph).toEqual(createSystemOneGraphPreset());
      expect((await router.queryAgentById({ id: edited.id })).decisionGraph).toEqual(empty);
      expect((await router.queryAgentById({ id: customized.id })).decisionGraph).toEqual(custom);
      await app.get(AgentDecisionGraphMigrationSeed).onModuleInit();
      expect((await router.queryAgentById({ id: edited.id })).decisionGraph).toEqual(empty);
    } finally {
      await app.close();
    }
  });
  it('selects a granted advisor, runs its child executor, observes the result and returns it', async () => {
    const requests: Array<{ questions: Record<string, { criteria: Record<string, string> }> }> = [];
    const choices = ['tools:search', 'tools:execute:ask_advisor_backend', 'result:first'];
    globalThis.fetch = (async (_url: string | URL | Request, options?: RequestInit) => {
      const request = JSON.parse(String(options?.body));
      requests.push(request);
      const question = Object.keys(request.questions)[0];
      const selected = choices.shift();
      const choice = selected === 'result:first' ? Object.keys(request.questions[question].criteria).find((id) => id.startsWith('result:')) : selected;
      return Response.json({ answers: { [question]: { type: 'choice', choice } } });
    }) as typeof fetch;
    const consultations: unknown[] = [];
    const adapter = new SystemOneChatAdapter(
      {
        resolve: async () => ({
          toolPermissions: [{ kind: ToolCallPermissionKind.ADVISOR, advisorAgentId: 'child-1', advisorAgent: { name: 'Backend' } }],
          skills: [],
        }),
      } as any,
      {
        buildToolSet: async () => ({
          ask_advisor_backend: {
            description: 'Ask Backend',
            inputSchema: {
              type: 'object',
              properties: { question: { type: 'string', default: 'Qual versão do NestJS?' } },
              required: ['question'],
              additionalProperties: false,
            },
          },
        }),
      } as any,
      {
        // biome-ignore lint/correctness/useYield: the child Agent fixture returns its terminal result.
        async *consultAdvisorStream(input: unknown) {
          consultations.push(input);
          return { text: 'NestJS 11' };
        },
      } as any,
      {} as any,
    );
    const stream = adapter.run({
      agent: { id: 'parent-1', defaultResponses: [] } as any,
      model: { name: 'jev-latest', provider: { name: 'typesafe', apiKey: 'test-key', baseUrl: 'https://api.typesafe.ai' } } as any,
      userSettings: {} as any,
      userPrompt: 'Qual versão do NestJS?',
      systemPrompt: 'Use o Agent Backend',
      conversationId: 'conversation-1' as any,
      generationRunId: 'run-1' as any,
    });
    const events: Array<{ type: string }> = [];
    let next = await stream.next();
    while (!next.done) {
      events.push(next.value as { type: string });
      next = await stream.next();
    }
    expect(consultations).toHaveLength(1);
    expect(consultations[0]).toMatchObject({
      advisorRef: { id: 'child-1' },
      question: 'Qual versão do NestJS?',
      depth: 1,
      executionContext: { generationRunId: 'run-1' },
    });
    expect(events.filter((event) => event.type !== 'action-surface').map((event) => event.type)).toEqual(['tool-call', 'tool-result', 'text-delta', 'finish']);
    expect(next.value.providerMetadata.observations).toMatchObject([{ toolName: 'ask_advisor_backend', ok: true, result: { text: 'NestJS 11' } }]);
    expect(next.value.providerMetadata.terminal.source).toBe('tool_result');
    // FIX 2: a delivered Tool result is rendered as a readable presentation. A structured
    // result is a JSON code block so its formatting/newlines survive Markdown rendering in the chat.
    expect(next.value.text).toBe(['```json', JSON.stringify({ text: 'NestJS 11' }, null, 2), '```'].join('\n'));
    expect(requests.map((request) => Object.keys(request.questions)[0])).toEqual(['next_action', 'next_action', 'next_action']);
  });
});
