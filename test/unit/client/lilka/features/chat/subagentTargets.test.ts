import { describe, expect, it } from 'bun:test';
import { getRetainedConversationSubagents, publishConversationSubagents } from '@/client/lilka/features/chat/subagentTargets';
import type { SubagentState } from '@/client/lilka/types';

function subagent(id: string, status: SubagentState['status']): SubagentState {
  return { id, depth: 1, role: `Role ${id}`, text: `Output ${id}`, status };
}

describe('subagent targets', () => {
  it('keeps completed subagents available when live streaming state is cleared', () => {
    const conversationId = 'conversation-retained';
    publishConversationSubagents(conversationId, new Map([['agent-1', subagent('agent-1', 'done')]]));
    publishConversationSubagents(conversationId, new Map());

    expect([...getRetainedConversationSubagents(conversationId).keys()]).toEqual(['agent-1']);
  });

  it('accumulates subagents from later generations in the same conversation', () => {
    const conversationId = 'conversation-accumulated';
    publishConversationSubagents(conversationId, new Map([['agent-1', subagent('agent-1', 'done')]]));
    publishConversationSubagents(conversationId, new Map([['agent-2', subagent('agent-2', 'running')]]));

    expect([...getRetainedConversationSubagents(conversationId).keys()]).toEqual(['agent-1', 'agent-2']);
  });
});
