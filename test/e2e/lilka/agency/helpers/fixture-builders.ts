import type { MessageStreamChunk } from '../../../../../src/server/shared/types/message-generation.type';

export type MockFixture = MessageStreamChunk[];

/** Simple text response fixture */
export function textResponse(text: string): MockFixture {
  return [
    { type: 'text-delta', text },
    { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } },
  ];
}

/** Quality gate pass fixture */
export function qualityGatePass(feedback = 'Approved'): MockFixture {
  return textResponse(JSON.stringify({ passed: true, feedback }));
}

/** Quality gate fail fixture */
export function qualityGateFail(feedback: string): MockFixture {
  return textResponse(JSON.stringify({ passed: false, feedback }));
}

/** Error fixture that will cause the mock to throw */
export function errorResponse(message: string): MockFixture {
  return [{ type: 'error', error: message }];
}

/** Slow fixture with many chunks for testing cancellation */
export function slowResponse(wordCount: number, text = 'word'): MockFixture {
  const chunks: MockFixture = [];
  for (let i = 0; i < wordCount; i++) {
    chunks.push({ type: 'text-delta', text: `${text}${i} ` });
  }
  chunks.push({ type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 10, outputTokens: wordCount, totalTokens: 10 + wordCount } });
  return chunks;
}
