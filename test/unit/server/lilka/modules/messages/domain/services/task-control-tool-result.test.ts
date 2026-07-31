import { describe, expect, it } from 'bun:test';
import { hasSuccessfulCorrelatedToolResult } from '@/server/lilka/messages/domain/services/task-control-tool-result';

describe('hasSuccessfulCorrelatedToolResult', () => {
  it('does not accept a rejected finish call when a later send_task succeeds', () => {
    const rejectedFinish = {
      type: 'tool-call',
      toolCallId: 'finish-1',
      toolName: 'finish_task_with_status',
      input: { status: 'completed', summary: 'too early' },
    };
    const successfulSend = {
      type: 'tool-call',
      toolCallId: 'send-1',
      toolName: 'send_task',
      input: { instruction: 'continue', targetStepId: 'review' },
    };
    const parts = [
      rejectedFinish,
      {
        type: 'tool-result',
        toolCallId: 'finish-1',
        toolName: 'finish_task_with_status',
        output: { success: false, code: 'TASK_STEP_NOT_TERMINAL' },
      },
      successfulSend,
      { type: 'tool-result', toolCallId: 'send-1', toolName: 'send_task', output: { success: true } },
    ];

    expect(hasSuccessfulCorrelatedToolResult(parts, rejectedFinish, 'finish_task_with_status')).toBe(false);
    expect(hasSuccessfulCorrelatedToolResult(parts, successfulSend, 'send_task')).toBe(true);
  });

  it('requires a correlated success result instead of accepting a bare call', () => {
    const call = { type: 'tool-call', toolCallId: 'finish-1', toolName: 'finish_task_with_status', input: {} };
    expect(hasSuccessfulCorrelatedToolResult([call], call, 'finish_task_with_status')).toBe(false);
  });
});
