import { randomUUID } from 'node:crypto';
import type { MessageStreamChunk } from '../../../../src/server/shared/types/message-generation.type';
import type { MockFixture } from '../chat-fixture';

export function textFixture(text: string): MockFixture {
  const words = text.split(' ');
  const chunks: MessageStreamChunk[] = words.map((w, i) => ({
    type: 'text-delta',
    text: i === 0 ? w : ` ${w}`,
  }));
  chunks.push({ type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 10, outputTokens: words.length, totalTokens: 10 + words.length } });
  return chunks;
}

export function reasoningFixture(reasoning: string, answer: string): MockFixture {
  return [
    { type: 'reasoning-delta', text: reasoning },
    { type: 'text-delta', text: answer },
    { type: 'finish', finishReason: 'stop' },
  ];
}

export function toolCallFixture(toolName: string, input: unknown, output: unknown): MockFixture {
  const toolCallId = randomUUID();
  return [
    { type: 'tool-call', toolCallId, toolName, input },
    { type: 'tool-result', toolCallId, toolName, output },
    { type: 'text-delta', text: `Used ${toolName} successfully.` },
    { type: 'finish', finishReason: 'stop' },
  ];
}

export function multiStepFixture(steps: Array<{ toolName: string; input: unknown; output: unknown }>, finalText: string): MockFixture {
  const chunks: MessageStreamChunk[] = [];
  for (const step of steps) {
    const toolCallId = randomUUID();
    chunks.push({ type: 'tool-call', toolCallId, toolName: step.toolName, input: step.input });
    chunks.push({ type: 'tool-result', toolCallId, toolName: step.toolName, output: step.output });
    chunks.push({ type: 'finish-step', finishReason: 'tool-calls' });
  }
  chunks.push({ type: 'text-delta', text: finalText });
  chunks.push({ type: 'finish', finishReason: 'stop' });
  return chunks;
}

export function errorFixture(errorMessage: string): MockFixture {
  return [{ type: 'error', error: errorMessage }];
}

export function toolErrorFixture(toolName: string, input: unknown, error: string): MockFixture {
  const toolCallId = randomUUID();
  return [
    { type: 'tool-call', toolCallId, toolName, input },
    { type: 'tool-error', toolCallId, toolName, error },
    { type: 'text-delta', text: `Tool ${toolName} failed.` },
    { type: 'finish', finishReason: 'stop' },
  ];
}
