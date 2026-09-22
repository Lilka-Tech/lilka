import { expect, test } from 'bun:test';
import { jsonSchema } from 'ai';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { AgentRouter } from '@/server/lilka/agents/inbound/routers/agent.router';
import { AgentCompositionSeedService } from '@/server/lilka/agents/outbound/seed/agent-composition-seed.service';
import { ToolSetBuilderContract } from '@/server/lilka/messages/domain/contracts/tool-set-builder.contract';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
import { MessageRouter } from '@/server/lilka/messages/inbound/routers/message.router';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { createPersistedRuntimeHarness } from '../../../../fixtures/cognitive-runtime/persisted-runtime-harness';

test('four persisted composition seeds execute through the public conversation route with their declared controllers', async () => {
  const h = await createPersistedRuntimeHarness();
  const calls: string[] = [];
  h.stub.options.onRequest = () => {
    calls.push('decision');
  };
  h.stub.options.onModelRequest = () => {
    calls.push('model');
  };
  try {
    const installed = await h.app
      .get(AgentCompositionSeedService)
      .install({ projectId: h.projectId!, decisionEngine: { kind: 'decision', id: h.decision.id }, generativeEngine: { kind: 'model', id: h.model.id } });
    const builder = h.app.get(ToolSetBuilderContract);
    const build = builder.buildToolSet.bind(builder);
    const effects: unknown[] = [];
    h.stub.options.completeDistribution = true;
    h.stub.options.probabilityTrue = () => (effects.length ? 1 : 0);
    builder.buildToolSet = async (...args) => {
      const tools = await build(...args);
      const original = tools.record_status!;
      return {
        record_status: {
          ...original,
          inputSchema: jsonSchema({
            type: 'object',
            properties: { enabled: { type: 'boolean', const: true }, count: { type: 'integer', const: 2 } },
            required: ['enabled', 'count'],
            additionalProperties: false,
          }),
          execute: async (value: Record<string, unknown>, signal: AbortSignal) => {
            effects.push(value);
            return original.execute!(value, signal);
          },
        },
      } as any;
    };
    h.stub.options.choose = (id, question) => {
      if (id === 'next_action') return Object.keys(question.criteria).find((key) => key.startsWith('proposal:')) ?? 'DONE';
      if (id === 'routing_action') return 'INVOKE_TOOL';
      if (id === 'tool_choice') return 'tool:record_status';
      return Object.keys(question.criteria)[0];
    };
    const router = h.app.get(MessageRouter);
    const service = h.app.get(ConversationGenerationRunService);
    for (const [key, agent] of Object.entries(installed.agents)) {
      if (key === 'system2First') {
        const alternative = await h.app
          .get(CreateModelUseCase)
          .execute({ providerId: h.model.provider!.id, name: 'configured-fallback', supportsTools: true, supportsStreaming: true });
        await h.app.get(UpdateAgentUseCase).execute(agent.id, {
          cognitivePolicy: {
            ...agent.cognitivePolicy!,
            routes: {
              ...agent.cognitivePolicy!.routes,
              loop: {
                ...agent.cognitivePolicy!.routes.loop!,
                engines: [...agent.cognitivePolicy!.routes.loop!.engines, { kind: 'model', id: alternative.id }],
                fallbackOn: ['error'],
              },
            },
          },
        });
      }
      const preview = await h.app.get(AgentRouter).queryAgentEffectiveRuntime({ agentId: agent.id, projectId: h.projectId });
      h.stub.requests.length = 0;
      h.stub.modelRequests.length = 0;
      effects.length = 0;
      calls.length = 0;
      h.stub.options.failFirstModelRequest = key === 'system2First';
      h.stub.options.failFirstDecisionRequest = key === 'system1First';
      const started = await router.startConversationGeneration({ agentId: agent.id, projectId: h.projectId, userPrompt: 'Record the project status.' } as any);
      let run = await service.queryRunById(started.runId);
      for (let i = 0; run && ['pending', 'running'].includes(run.status) && i < 300; i++) {
        await Bun.sleep(10);
        run = await service.queryRunById(started.runId);
      }
      expect({ key, status: run?.status, error: run?.error }).toEqual({ key, status: 'completed', error: undefined });
      expect(run?.executorKind).toBe(key.startsWith('system1') ? 'closed' : 'generative');
      expect(run?.effectivePolicyHash).toBe(preview.effectivePolicyHash);
      const messages = await h.db.getRepository(MessageEntity).findBy({ conversationId: started.conversationId });
      const output = JSON.stringify(messages);
      expect(output).toContain(key.startsWith('system1') ? 'fixture-effect-recorded' : 'Local model completed the task.');
      expect(effects).toEqual([{ enabled: true, count: 2 }]);
      if (key === 'system1Only') {
        expect(h.stub.modelRequests).toEqual([]);
        expect(calls).toEqual(['decision', 'decision']);
      }
      if (key === 'system1First') {
        expect(calls).toEqual(['decision', 'model', 'decision', 'decision', 'decision']);
        expect(h.stub.modelRequests.map((request) => request.model)).toEqual([h.model.name]);
        expect(output).toContain('Local model completed the task.');
        expect(run?.closedTrace?.filter((entry) => entry.kind === 'generation').map((entry) => entry.outcome)).toEqual(['requested', 'completed']);
      }
      if (key === 'system2Only') {
        expect(h.stub.requests).toEqual([]);
        expect(calls).toEqual(['model', 'model']);
      }
      if (key === 'system2First') {
        expect(calls).toEqual(['decision', 'decision', 'model', 'decision', 'decision', 'model', 'model']);
        expect(h.stub.modelRequests.map((request) => request.model)).toEqual([h.model.name, 'configured-fallback', 'configured-fallback']);
      }
    }
  } finally {
    await h.close();
  }
}, 30000);
