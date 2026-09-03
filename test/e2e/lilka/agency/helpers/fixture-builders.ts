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
  const toolCallId = `send-task-${crypto.randomUUID()}`;
  return [
    {
      type: 'tool-call',
      toolCallId,
      toolName: 'send_task',
      input: { instruction, targetStepId: targetStepId ?? null, ...(label ? { label } : {}) },
    },
    { type: 'tool-result', toolCallId, toolName: 'send_task', output: { success: true } },
    { type: 'text-delta', text: instruction.slice(0, 80) },
    { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } },
  ];
}

/** Finaliza a task pela rota obrigatória do step Finalizado. */
export function finalizeAgencyTaskResponse(
  _finalStepId: string,
  instruction = 'Task finalized successfully',
  _label: AgencyOutcomeLabel = 'concluído',
): MockFixture {
  return [
    { type: 'text-delta', text: instruction.slice(0, 80) },
    { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } },
  ];
}

/** @deprecated Use sendTaskResponse with the inner agency Finalizado step id. */
export function completeSubagencyResponse(output: string, finalStepId: string): MockFixture {
  return sendTaskResponse(output, finalStepId, 'concluído');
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
