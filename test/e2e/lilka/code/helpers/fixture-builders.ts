import { randomUUID } from 'node:crypto';
import type { MessageStreamChunk } from '../../../../../src/server/shared/types/message-generation.type';

export type MockFixture = MessageStreamChunk[];

export function textResponse(text: string): MockFixture {
  const words = text.split(' ');
  const chunks: MessageStreamChunk[] = words.map((w, i) => ({
    type: 'text-delta',
    text: i === 0 ? w : ` ${w}`,
  }));
  chunks.push({ type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 10, outputTokens: words.length, totalTokens: 10 + words.length } });
  return chunks;
}

export function toolCallResponse(toolName: string, input: unknown, output: unknown, finalText?: string): MockFixture {
  const toolCallId = randomUUID();
  const chunks: MessageStreamChunk[] = [
    { type: 'tool-call', toolCallId, toolName, input },
    { type: 'tool-result', toolCallId, toolName, output },
  ];
  if (finalText) chunks.push({ type: 'text-delta', text: finalText });
  chunks.push({ type: 'finish', finishReason: 'stop' });
  return chunks;
}

export function multiStepResponse(steps: Array<{ toolName: string; input: unknown; output: unknown }>, finalText: string): MockFixture {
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

export function errorResponse(message: string): MockFixture {
  return [{ type: 'error', error: message }];
}

export function reasoningResponse(reasoning: string, answer: string): MockFixture {
  return [
    { type: 'reasoning-delta', text: reasoning },
    { type: 'text-delta', text: answer },
    { type: 'finish', finishReason: 'stop' },
  ];
}
