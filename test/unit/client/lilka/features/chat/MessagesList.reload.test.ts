import { describe, expect, it } from 'bun:test';
import {
  resolveAgentMsgParts,
  shouldHideDuplicatePersistedAssistant,
} from '@/client/lilka/features/chat/components/MessagesList/MessagesList';
import type { ConversationStreamingState } from '@/client/lilka/hooks/useConversationStream';
import type { ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';

type Message = ConversationResponse['messages'][number];

function assistantMessage(overrides: Partial<Message> & Pick<Message, 'id'>): Message {
  return {
    role: 'assistant',
    content: '',
    createdAt: new Date('2026-09-01T14:37:57.000Z'),
    ...overrides,
  };
}

function emptyStreamingState(overrides: Partial<ConversationStreamingState> = {}): ConversationStreamingState {
  return {
    text: '',
    toolCalls: [],
    parts: [],
    agencySteps: [],
    fallbackEvents: [],
    contextCheckpoints: [],
    ...overrides,
  };
}

describe('resolveAgentMsgParts on reload', () => {
  it('renders tool calls from persisted streamParts when assistant text is empty', () => {
    const parts = resolveAgentMsgParts(
      assistantMessage({
        id: 'assistant-1',
        content: '',
        streamParts: [
          { type: 'tool-call', toolCallId: 'call-1', toolName: 'mcp-of-mcps/list_mcps', input: { query: 'finance' }, acpKind: 'fetch' },
          { type: 'tool-result', toolCallId: 'call-1', toolName: 'mcp-of-mcps/list_mcps', output: { servers: ['a'] } },
        ],
      }),
    );

    expect(parts?.some((part) => part.type === 'tool-call')).toBe(true);
    const tool = parts?.find((part) => part.type === 'tool-call');
    expect(tool?.type === 'tool-call' ? tool.toolCall.name : '').toBe('mcp-of-mcps/list_mcps');
  });

  it('prefers streamParts over empty legacy parts', () => {
    const parts = resolveAgentMsgParts(
      assistantMessage({
        id: 'assistant-2',
        content: '',
        parts: [{ type: 'text', text: '' }],
        streamParts: [{ type: 'tool-call', toolCallId: 'call-2', toolName: 'Read', input: { path: 'a.ts' } }],
      }),
    );

    expect(parts?.some((part) => part.type === 'tool-call')).toBe(true);
  });

  it('hydrates AI SDK tool-input deltas into a single tool call', () => {
    const parts = resolveAgentMsgParts(
      assistantMessage({
        id: 'assistant-3',
        content: '""',
        streamParts: [
          { type: 'tool-input-delta', toolCallId: 'call-3', inputTextDelta: '{"pattern":"foo"' },
          { type: 'tool-input-delta', toolCallId: 'call-3', inputTextDelta: '}' },
          { type: 'tool-call', toolCallId: 'call-3', toolName: 'grep', input: {} },
          { type: 'tool-result', toolCallId: 'call-3', toolName: 'grep', output: 'matches' },
        ],
      }),
    );

    const tool = parts?.find((part) => part.type === 'tool-call');
    expect(tool?.type === 'tool-call' ? tool.toolCall.input : '').toContain('foo');
  });
});

describe('shouldHideDuplicatePersistedAssistant', () => {
  it('does not hide persisted assistant while the live stream shell is still empty', () => {
    const msg = assistantMessage({
      id: 'assistant-4',
      content: '',
      streamParts: [{ type: 'tool-call', toolCallId: 'call-4', toolName: 'grep', input: { pattern: 'foo' } }],
    });

    expect(shouldHideDuplicatePersistedAssistant(msg, emptyStreamingState())).toBe(false);
  });

  it('hides persisted assistant only when the live stream already has visible content', () => {
    const msg = assistantMessage({ id: 'assistant-5', content: 'Resposta parcial' });
    const streaming = emptyStreamingState({
      text: 'Resposta parcial',
      parts: [{ type: 'text', text: 'Resposta parcial' }],
    });

    expect(shouldHideDuplicatePersistedAssistant(msg, streaming)).toBe(true);
  });
});
