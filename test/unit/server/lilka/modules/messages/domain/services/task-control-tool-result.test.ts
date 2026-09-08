import { describe, expect, it } from 'bun:test';
import { hasSuccessfulCorrelatedToolResult, hasSuccessfulTaskHandoff } from '@/server/lilka/messages/domain/services/task-control-tool-result';

it('stops SDK loops only on correlated successful handoff in the latest step', () => {
  const call = { toolName: 'send_task', toolCallId: 'send-1' };
  const result = { ...call, output: { success: true } };
  expect(hasSuccessfulTaskHandoff({ steps: [{ toolCalls: [call], toolResults: [result] }] })).toBe(true);
  for (const output of [undefined, { success: false }, 'invalid', { success: 'true' }]) {
    expect(hasSuccessfulTaskHandoff({ steps: [{ toolCalls: [call], toolResults: [{ ...result, output }] }] })).toBe(false);
  }
  expect(hasSuccessfulTaskHandoff({ steps: [{ toolCalls: [call], toolResults: [{ ...result, toolCallId: 'other' }] }] })).toBe(false);
  expect(hasSuccessfulTaskHandoff({ steps: [{ toolCalls: [call], toolResults: [result] }, {}] })).toBe(false);
  expect(hasSuccessfulTaskHandoff({ steps: [{ toolCalls: [call] }] })).toBe(false);
});

describe('hasSuccessfulCorrelatedToolResult', () => {
  it('does not accept a rejected call when a later send_task succeeds', () => {
    const rejectedComment = {
      type: 'tool-call',
      toolCallId: 'comment-1',
      toolName: 'post_task_comment',
      input: { type: 'summary', body: 'too early' },
    };
    const successfulSend = {
      type: 'tool-call',
      toolCallId: 'send-1',
      toolName: 'send_task',
      input: { instruction: 'continue', targetStepId: 'review' },
    };
    const parts = [
      rejectedComment,
      {
        type: 'tool-result',
        toolCallId: 'comment-1',
        toolName: 'post_task_comment',
        output: { success: false, code: 'COMMENT_REJECTED' },
      },
      successfulSend,
      { type: 'tool-result', toolCallId: 'send-1', toolName: 'send_task', output: { success: true } },
    ];

    expect(hasSuccessfulCorrelatedToolResult(parts, rejectedComment, 'post_task_comment')).toBe(false);
    expect(hasSuccessfulCorrelatedToolResult(parts, successfulSend, 'send_task')).toBe(true);
  });

  it('requires a correlated success result instead of accepting a bare call', () => {
    const call = { type: 'tool-call', toolCallId: 'send-1', toolName: 'send_task', input: {} };
    expect(hasSuccessfulCorrelatedToolResult([call], call, 'send_task')).toBe(false);
  });
});
