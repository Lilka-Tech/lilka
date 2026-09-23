import { describe, expect, it } from 'bun:test';
import { StableAgentLifecycle, type StableLifecycleEvent } from '@/server/lilka/messages/domain/services/stable-agent-lifecycle';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { AiAdapter } from '@/server/lilka/messages/outbound/adapters/ai.adapter';

const lifecycle = () => {
  const events: StableLifecycleEvent[] = [];
  return { events, service: new StableAgentLifecycle({ emit: (event) => events.push(event) }) };
};
const drain = async (stream: AsyncGenerator<unknown, unknown, unknown>) => {
  while (!(await stream.next()).done) {}
};

describe('stable lifecycle call-site wiring', () => {
  it('wraps the real conversation entry point with run then turn phases', async () => {
    const l = lifecycle();
    const useCase = Object.create(GenerateConversationStreamUseCase.prototype) as any;
    useCase.agentService = { queryAgentById: async () => ({ id: 'a1', cognitivePolicy: null }) };
    useCase.stableLifecycle = l.service;
    useCase.executeForAgent = async function* () {
      yield { type: 'text-delta', text: 'ok' };
      return 'ok';
    };
    await drain(useCase.execute({ agentId: 'a1', userPrompt: 'hi', generationRunId: 'run1' }));
    expect(l.events.map((e) => `${e.boundary}.${e.phase}`)).toEqual(['run.before', 'turn.before', 'turn.after', 'run.after']);
  });
  it('marks manual conversation execution at the real entry point', async () => {
    const l = lifecycle();
    const useCase = Object.create(GenerateConversationStreamUseCase.prototype) as any;
    useCase.agentService = { queryAgentById: async () => ({ id: 'a1', cognitivePolicy: null }) };
    useCase.stableLifecycle = l.service;
    useCase.executeForAgent = // biome-ignore lint/correctness/useYield: Fixture completes a stream without emitting chunks.
      async function* () {
        return 'ok';
      };
    await drain(useCase.execute({ agentId: 'a1', userPrompt: 'hi', generationRunId: 'manual1', lifecycleTrigger: 'manual' }));
    expect(l.events.every((e) => e.trigger === 'manual')).toBe(true);
  });
  it('marks scheduled conversation execution at the real entry point', async () => {
    const l = lifecycle();
    const useCase = Object.create(GenerateConversationStreamUseCase.prototype) as any;
    useCase.agentService = { queryAgentById: async () => ({ id: 'a1', cognitivePolicy: null }) };
    useCase.stableLifecycle = l.service;
    useCase.executeForAgent = // biome-ignore lint/correctness/useYield: Fixture completes a stream without emitting chunks.
      async function* () {
        return 'ok';
      };
    await drain(useCase.execute({ agentId: 'a1', userPrompt: 'hi', generationRunId: 'schedule1', lifecycleTrigger: 'schedule' }));
    expect(l.events.map((e) => e.trigger)).toEqual(['schedule', 'schedule', 'schedule', 'schedule']);
  });
  it('correlates child runs at the real conversation entry point', async () => {
    const l = lifecycle();
    const useCase = Object.create(GenerateConversationStreamUseCase.prototype) as any;
    useCase.agentService = { queryAgentById: async () => ({ id: 'a1', cognitivePolicy: null }) };
    useCase.stableLifecycle = l.service;
    useCase.executeForAgent = // biome-ignore lint/correctness/useYield: Fixture completes a stream without emitting chunks.
      async function* () {
        return 'ok';
      };
    await drain(useCase.execute({ agentId: 'a1', userPrompt: 'hi', generationRunId: 'child1', lifecycleTrigger: 'child', parentRunId: 'parent1' }));
    expect(l.events.every((e) => e.parentRunId === 'parent1')).toBe(true);
  });
  it('wraps the real AI adapter entry point with model phases', async () => {
    const l = lifecycle();
    const adapter = Object.create(AiAdapter.prototype) as any;
    adapter.moduleRef = { get: () => l.service };
    adapter.generateStreamInternal = async function* () {
      yield { type: 'text-delta', text: 'ok' };
      return { text: 'ok', streamParts: [] };
    };
    await drain(adapter.generateStream({ agent: { id: 'a1', cognitivePolicy: null }, model: { id: 'm1' }, generationRunId: 'run1', modelCallId: 'call1' }));
    expect(l.events.map((e) => `${e.boundary}.${e.phase}:${e.operationId}`)).toEqual(['model.before:call1', 'model.after:call1']);
  });
  it('marks child Engine invocation and parent correlation', async () => {
    const l = lifecycle();
    const adapter = Object.create(AiAdapter.prototype) as any;
    adapter.moduleRef = { get: () => l.service };
    adapter.generateStreamInternal = // biome-ignore lint/correctness/useYield: Fixture completes a stream without emitting chunks.
      async function* () {
        return { text: 'ok', streamParts: [] };
      };
    await drain(
      adapter.generateStream({
        agent: { id: 'a1', cognitivePolicy: null },
        model: { id: 'm1' },
        generationRunId: 'parent1',
        modelCallId: 'child-model',
        childExecution: { depth: 1 },
      }),
    );
    expect(l.events).toMatchObject([
      { trigger: 'child', parentRunId: 'parent1' },
      { trigger: 'child', parentRunId: 'parent1' },
    ]);
  });
});
