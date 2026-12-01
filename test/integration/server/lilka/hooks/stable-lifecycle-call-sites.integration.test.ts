import { describe, expect, it } from 'bun:test';
import { StableAgentLifecycle, type StableLifecycleEvent } from '@/server/lilka/messages/domain/services/stable-agent-lifecycle';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';

const lifecycle = () => {
  const events: StableLifecycleEvent[] = [];
  return { events, service: new StableAgentLifecycle({ emit: (event) => events.push(event) }) };
};
const drain = async (stream: AsyncGenerator<unknown, unknown, unknown>) => {
  while (!(await stream.next()).done) {}
};

describe('stable lifecycle call-site wiring', () => {
  it('wraps the real conversation entry point with session then turn events', async () => {
    const l = lifecycle();
    const useCase = Object.create(GenerateConversationStreamUseCase.prototype) as any;
    useCase.agentService = { queryAgentById: async () => ({ id: 'a1', cognitivePolicy: null }) };
    useCase.conversationService = {
      create: async (data: any) => ({ ...data, id: 'conversation-1' }),
      queryById: async () => ({ id: 'conversation-1', projectId: null }),
    };
    useCase.messagesRepository = { findHistoryByConversationId: async () => [], countUserMessages: async () => 0 };
    useCase.stableLifecycle = l.service;
    useCase.executeForAgent = async function* () {
      yield { type: 'text-delta', text: 'ok' };
      return 'ok';
    };
    await drain(useCase.execute({ agentId: 'a1', userPrompt: 'hi', generationRunId: 'run1' }));
    expect(l.events.every((event) => event.conversationId === 'conversation-1')).toBe(true);
    expect(l.events.map((e) => e.eventName)).toEqual(['session_start', 'agent_message_before', 'agent_message_after', 'session_end']);
  });
  it('marks manual conversation execution at the real entry point', async () => {
    const l = lifecycle();
    const useCase = Object.create(GenerateConversationStreamUseCase.prototype) as any;
    useCase.agentService = { queryAgentById: async () => ({ id: 'a1', cognitivePolicy: null }) };
    useCase.conversationService = {
      create: async (data: any) => ({ ...data, id: 'conversation-1' }),
      queryById: async () => ({ id: 'conversation-1', projectId: null }),
    };
    useCase.messagesRepository = { findHistoryByConversationId: async () => [], countUserMessages: async () => 0 };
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
    useCase.conversationService = {
      create: async (data: any) => ({ ...data, id: 'conversation-1' }),
      queryById: async () => ({ id: 'conversation-1', projectId: null }),
    };
    useCase.messagesRepository = { findHistoryByConversationId: async () => [], countUserMessages: async () => 0 };
    useCase.stableLifecycle = l.service;
    useCase.executeForAgent = // biome-ignore lint/correctness/useYield: Fixture completes a stream without emitting chunks.
      async function* () {
        return 'ok';
      };
    await drain(useCase.execute({ agentId: 'a1', userPrompt: 'hi', generationRunId: 'schedule1', lifecycleTrigger: 'schedule' }));
    expect(l.events.map((e) => e.trigger)).toEqual(['schedule', 'schedule', 'schedule', 'schedule']);
  });
  it('correlates child runs at the real conversation entry point (subagent events)', async () => {
    const l = lifecycle();
    const useCase = Object.create(GenerateConversationStreamUseCase.prototype) as any;
    useCase.agentService = { queryAgentById: async () => ({ id: 'a1', cognitivePolicy: null }) };
    useCase.conversationService = {
      create: async (data: any) => ({ ...data, id: 'conversation-1' }),
      queryById: async () => ({ id: 'conversation-1', projectId: null }),
    };
    useCase.messagesRepository = { findHistoryByConversationId: async () => [], countUserMessages: async () => 0 };
    useCase.stableLifecycle = l.service;
    useCase.executeForAgent = // biome-ignore lint/correctness/useYield: Fixture completes a stream without emitting chunks.
      async function* () {
        return 'ok';
      };
    await drain(useCase.execute({ agentId: 'a1', userPrompt: 'hi', generationRunId: 'child1', lifecycleTrigger: 'child', parentRunId: 'parent1' }));
    expect(l.events.every((e) => e.parentRunId === 'parent1')).toBe(true);
    expect(l.events.every((event) => event.conversationId === 'conversation-1')).toBe(true);
    // The run boundary now distinguishes subagent runs; the turn boundary is shared.
    expect(l.events.map((e) => e.eventName)).toEqual(['subagent_start', 'agent_message_before', 'agent_message_after', 'subagent_stop']);
  });
});
