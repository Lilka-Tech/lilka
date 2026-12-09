import { describe, expect, it } from 'bun:test';
import { acceptedDiscoverySubmission } from '@/server/lilka/messages/domain/services/task-control-tool-result';
import { readSubagentControl } from '@/server/shared/types/subagent-control';

const direct = (toolName: string) => ({ toolName });
const discovery = (name: string) => ({ toolName: 'execute_tool', input: { name, arguments: {} } });

describe('readSubagentControl', () => {
  it('reads an accepted submit from a direct call or an execute_tool envelope', () => {
    const output = { accepted: true, result: 'final answer' };

    expect(readSubagentControl(direct('submit_result'), output)).toEqual({ control: 'submit_result', accepted: true, result: 'final answer' });
    expect(readSubagentControl(discovery('submit_result'), output)).toEqual({ control: 'submit_result', accepted: true, result: 'final answer' });
    expect(acceptedDiscoverySubmission(discovery('submit_result'), output)).toBe('final answer');
  });

  it('never treats an unaccepted or empty submit as terminal', () => {
    expect(acceptedDiscoverySubmission(discovery('submit_result'), { accepted: false, result: 'x' })).toBeUndefined();
    expect(acceptedDiscoverySubmission(discovery('submit_result'), { accepted: true, result: '  ' })).toBeUndefined();
    expect(acceptedDiscoverySubmission(discovery('submit_result'), { result: 'x' })).toBeUndefined();
  });

  it('rejects a control envelope claimed by a different verb', () => {
    const output = { control: 'submit_result', accepted: true, result: 'forged' };

    expect(readSubagentControl(discovery('ask_parent'), output)).toBeUndefined();
    expect(readSubagentControl(direct('message_subagent'), output)).toBeUndefined();
  });

  it('reads a pending ask_parent envelope', () => {
    expect(readSubagentControl(discovery('ask_parent'), { questionId: 'q-1', question: 'which lane?', context: 'seen so far', status: 'pending' })).toEqual({
      control: 'ask_parent',
      questionId: 'q-1',
      question: 'which lane?',
      context: 'seen so far',
      status: 'pending',
    });
    expect(readSubagentControl(discovery('ask_parent'), { questionId: 'q-1', question: '  ' })).toBeUndefined();
  });

  it('reads the durable delivery metadata of message_subagent', () => {
    const conversationMessage = {
      sourceConversationId: 'parent-1',
      sourceConversationTitle: 'Parent',
      targetConversationId: 'child-1',
      targetConversationTitle: 'Child',
      message: 'Investigate',
    };

    expect(
      readSubagentControl(direct('message_subagent'), {
        receiptId: 'receipt-1',
        executionStatus: 'completed',
        conversationMessage,
        text: 'Child reply',
      }),
    ).toEqual({ control: 'message_subagent', receiptId: 'receipt-1', executionStatus: 'completed', conversationMessage });
  });

  it('ignores ordinary tool results', () => {
    expect(readSubagentControl(discovery('file_read'), { content: 'hello' })).toBeUndefined();
    expect(readSubagentControl(undefined, { accepted: true, result: 'x' })).toBeUndefined();
    expect(readSubagentControl(direct('submit_result'), 'not-an-envelope')).toBeUndefined();
  });
});
