import type { AgencyOutcomeLabel } from '@/server/shared/constants/agency-final-step.constants';
import type { MessageStreamChunk } from '../../../../../src/server/shared/types/message-generation.type';

export type MockFixture = MessageStreamChunk[];

/** Simple text response fixture */
export function textResponse(text: string): MockFixture {
  return [
    { type: 'text-delta', text },
    { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } },
  ];
}

/** Routes workflow via send_task (dynamic multi-path routing) */
export function sendTaskResponse(instruction: string, targetStepId?: string, label?: AgencyOutcomeLabel): MockFixture {
  return [
    {
      type: 'tool-call',
      toolName: 'send_task',
      input: { instruction, targetStepId: targetStepId ?? null, ...(label ? { label } : {}) },
    },
    { type: 'text-delta', text: instruction.slice(0, 80) },
    { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } },
  ];
}

/** Finaliza a task pela rota obrigatória do step Finalizado. */
export function finalizeAgencyTaskResponse(
  finalStepId: string,
  instruction = 'Task finalized successfully',
  label: AgencyOutcomeLabel = 'concluído',
): MockFixture {
  return sendTaskResponse(instruction, finalStepId, label);
}

/** Explicitly leave a nested agency and hand its result back to its parent. */
export function completeSubagencyResponse(output: string, targetStepId?: string): MockFixture {
  return [
    {
      type: 'tool-call',
      toolName: 'complete_subagency',
      input: { output, targetStepId: targetStepId ?? null },
    },
    { type: 'text-delta', text: output },
    { type: 'finish', finishReason: 'stop' },
  ];
}

/** @deprecated Use sendTaskResponse for dynamic routing tests */
export function qualityGatePass(feedback = 'Approved'): MockFixture {
  return textResponse(JSON.stringify({ passed: true, feedback }));
}

/** @deprecated Use sendTaskResponse for dynamic routing tests */
export function qualityGateFail(feedback: string): MockFixture {
  return textResponse(JSON.stringify({ passed: false, feedback }));
}

/** Error fixture that will cause the mock to throw */
export function errorResponse(message: string): MockFixture {
  return [{ type: 'error', error: message }];
}

/** Slow fixture with delays between chunks for testing cancellation */
export function slowResponse(iterations: number, text = 'word', delayMs = 30): MockFixture {
  const chunks: MockFixture = [];
  for (let i = 0; i < iterations; i++) {
    chunks.push({ type: 'mock-delay', ms: delayMs } as unknown as MessageStreamChunk);
    chunks.push({ type: 'text-delta', text: `${text}${i} ` });
  }
  chunks.push({ type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 10, outputTokens: iterations, totalTokens: 10 + iterations } });
  return chunks;
}
