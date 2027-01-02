import { describe, expect, it } from 'bun:test';
import {
  hasSuccessfulCorrelatedToolResult,
  hasSuccessfulSendTaskHandoff,
  hasSuccessfulTaskHandoff,
  isDirectOrWrappedSendTaskCall,
} from '@/server/lilka/messages/domain/services/task-control-tool-result';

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

describe('direct and execute_tools-wrapped send_task handoff detection', () => {
  it('recognizes direct send_task and single-tool execute_tools/execute_tool wrappers while rejecting code_mode and other tools', () => {
    expect(isDirectOrWrappedSendTaskCall({ type: 'tool-call', toolName: 'send_task', input: {} })).toBe(true);
    expect(
      isDirectOrWrappedSendTaskCall({
        type: 'tool-call',
        toolName: 'execute_tools',
        input: { name: 'send_task', args: { targetStepId: 'review', instruction: 'done' } },
      }),
    ).toBe(true);
    expect(
      isDirectOrWrappedSendTaskCall({
        type: 'tool-call',
        toolName: 'execute_tool',
        input: { name: 'send_task', arguments: { targetStepId: 'review', instruction: 'done' } },
      }),
    ).toBe(true);
    expect(
      isDirectOrWrappedSendTaskCall({
        type: 'tool-call',
        toolName: 'execute_tools',
        input: { name: 'send_task', code_mode: true, code: 'return 1;' },
      }),
    ).toBe(false);
    expect(
      isDirectOrWrappedSendTaskCall({
        type: 'tool-call',
        toolName: 'execute_tools',
        input: { name: 'file_read', args: { path: 'a.ts' } },
      }),
    ).toBe(false);
  });

  it('requires correlated success for execute_tools-wrapped send_task in stream parts and step stopWhen checks', () => {
    const wrappedCall = {
      type: 'tool-call',
      toolCallId: 'et-send-1',
      toolName: 'execute_tools',
      input: { name: 'send_task', args: { targetStepId: 'final', instruction: 'done' } },
    };
    const okParts = [wrappedCall, { type: 'tool-result', toolCallId: 'et-send-1', toolName: 'execute_tools', output: { success: true } }];
    const failedParts = [
      wrappedCall,
      { type: 'tool-result', toolCallId: 'et-send-1', toolName: 'execute_tools', output: { success: false, error: 'Rejected route' } },
    ];
    const mismatchedParts = [wrappedCall, { type: 'tool-result', toolCallId: 'other-id', toolName: 'execute_tools', output: { success: true } }];

    expect(hasSuccessfulSendTaskHandoff(okParts)).toBe(true);
    expect(hasSuccessfulSendTaskHandoff(failedParts)).toBe(false);
    expect(hasSuccessfulSendTaskHandoff(mismatchedParts)).toBe(false);

    expect(
      hasSuccessfulTaskHandoff({
        steps: [
          {
            toolCalls: [{ toolName: 'execute_tools', toolCallId: 'et-send-1', input: { name: 'send_task', args: {} } }],
            toolResults: [{ toolName: 'execute_tools', toolCallId: 'et-send-1', output: { success: true } }],
          },
        ],
      }),
    ).toBe(true);
    expect(
      hasSuccessfulTaskHandoff({
        steps: [
          {
            toolCalls: [{ toolName: 'execute_tools', toolCallId: 'et-file-1', input: { name: 'file_read', args: {} } }],
            toolResults: [{ toolName: 'execute_tools', toolCallId: 'et-file-1', output: { success: true } }],
          },
        ],
      }),
    ).toBe(false);
  });
});
