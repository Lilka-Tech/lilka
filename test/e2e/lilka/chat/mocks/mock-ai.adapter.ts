import { Injectable } from '@nestjs/common';
import { AiContract } from '@/server/lilka/messages/domain/contracts/ai.contract';
import { TaskCancelledError } from '@/server/lilka/tasks/domain/errors/task-cancelled.error';
import type { AssistantGenerationResult, MessageStreamChunk } from '@/server/shared/types/message-generation.type';

export type MockFixture = MessageStreamChunk[];
type MockDelayChunk = { type: 'mock-delay'; ms: number };

function isMockDelayChunk(chunk: MessageStreamChunk): chunk is MockDelayChunk {
  return typeof chunk === 'object' && chunk !== null && 'type' in chunk && chunk.type === 'mock-delay';
}

async function waitWithAbort(ms: number, abortSignal?: AbortSignal): Promise<void> {
  if (!abortSignal) {
    await new Promise((resolve) => setTimeout(resolve, ms));
    return;
  }

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      abortSignal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      abortSignal.removeEventListener('abort', onAbort);
      reject(new TaskCancelledError());
    };

    if (abortSignal.aborted) {
      clearTimeout(timer);
      reject(new TaskCancelledError());
      return;
    }

    abortSignal.addEventListener('abort', onAbort, { once: true });
  });
}

@Injectable()
export class MockAiAdapter extends AiContract {
  private fixtures = new Map<string, MockFixture[]>();
  private stepFixtures = new Map<string, MockFixture[]>();
  private sequentialFixtures: MockFixture[] = [];
  private requestLog: Array<{ agentName: string; taskId?: string; stepId?: string | null; parsedPrompt: unknown; taskMissionContext: unknown }> = [];
  private generationLog: Array<{ agentName: string; text: string }> = [];
  private defaultFixture: MockFixture = [
    { type: 'text-delta', text: 'Mock response' },
    { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } },
  ];

  registerFixture(agentName: string, fixture: MockFixture): void {
    const existing = this.fixtures.get(agentName) ?? [];
    existing.push(fixture);
    this.fixtures.set(agentName, existing);
  }

  registerStepFixture(stepId: string, fixture: MockFixture): void {
    const existing = this.stepFixtures.get(stepId) ?? [];
    existing.push(fixture);
    this.stepFixtures.set(stepId, existing);
  }

  registerSequentialFixture(fixture: MockFixture): void {
    this.sequentialFixtures.push(fixture);
  }

  clearFixtures(): void {
    this.fixtures.clear();
    this.stepFixtures.clear();
    this.sequentialFixtures = [];
    this.generationLog = [];
    this.requestLog = [];
  }

  getRequestLog() {
    return structuredClone(this.requestLog);
  }

  getGenerationLog(): Array<{ agentName: string; text: string }> {
    return [...this.generationLog];
  }

  private resolveFixture(data: { agent: { name: string }; taskContext?: { stepId: string | null } | undefined }): MockFixture {
    // Priority 1: stepId match
    const stepId = data.taskContext?.stepId;
    if (stepId) {
      const stepQueue = this.stepFixtures.get(stepId);
      if (stepQueue?.length) return stepQueue.shift()!;
    }

    // Priority 2: agentName match
    const agentQueue = this.fixtures.get(data.agent.name);
    if (agentQueue?.length) return agentQueue.shift()!;

    for (const queue of this.fixtures.values()) {
      if (queue.length) return queue.shift()!;
    }

    // Priority 3: sequential (order of registration)
    if (this.sequentialFixtures.length) return this.sequentialFixtures.shift()!;

    // Priority 4: default
    return this.defaultFixture;
  }

  async *generateStream(data: {
    agent: { name: string };
    taskContext?: { taskId: string; stepId: string | null; agencyId: string | null };
    abortSignal?: AbortSignal;
    [key: string]: unknown;
  }): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    this.requestLog.push({
      agentName: data.agent.name,
      taskId: data.taskContext?.taskId,
      stepId: data.taskContext?.stepId,
      parsedPrompt: data.parsedPrompt ?? data.userPrompt,
      taskMissionContext: data.taskMissionContext,
    });
    const chunks = this.resolveFixture(data);
    this.generationLog.push({
      agentName: data.agent.name,
      text: chunks
        .filter((chunk) => chunk.type === 'text-delta')
        .map((chunk) => chunk.text)
        .join(''),
    });

    let text = '';
    for (const chunk of chunks) {
      if (isMockDelayChunk(chunk)) {
        await waitWithAbort(chunk.ms, data.abortSignal);
        continue;
      }

      if (chunk.type === 'text-delta') text += chunk.text;
      if (chunk.type === 'error') {
        throw new Error(typeof chunk.error === 'string' ? chunk.error : 'Mock AI error');
      }
      yield chunk;
    }

    return {
      text,
      streamParts: chunks.map((c) => ({ ...c })),
      usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
      finishReason: 'stop',
    };
  }

  async generateConversationTitle(): Promise<string> {
    return 'E2E Test Conversation';
  }
}
