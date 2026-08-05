import { describe, expect, it } from 'bun:test';
import { AcpSessionUpdateMapper } from '@/server/lilka/messages/outbound/adapters/acp-session-update.mapper';

function extractText(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map((item) => extractText(item)).join('');
  if (typeof value !== 'object') return '';
  const record = value as Record<string, unknown>;
  if (typeof record.text === 'string') return record.text;
  if ('content' in record) return extractText(record.content);
  return '';
}

describe('AcpSessionUpdateMapper', () => {
  it('routes agent_message_chunk to text-delta', () => {
    const mapper = new AcpSessionUpdateMapper(extractText);
    expect(
      mapper.map({
        sessionUpdate: 'agent_message_chunk',
        messageId: 'msg-1',
        content: { type: 'text', text: 'Hello' },
      }),
    ).toEqual([{ type: 'text-delta', text: 'Hello' }]);
  });

  it('routes agent_thought_chunk to reasoning-delta', () => {
    const mapper = new AcpSessionUpdateMapper(extractText);
    expect(
      mapper.map({
        sessionUpdate: 'agent_thought_chunk',
        messageId: 'thought-1',
        content: { type: 'text', text: 'Checking MCPs...' },
      }),
    ).toEqual([{ type: 'reasoning-delta', text: 'Checking MCPs...' }]);
  });

  it('keeps thought and agent message streams separate (OpenCode garble fix)', () => {
    const mapper = new AcpSessionUpdateMapper(extractText);
    const thought = mapper.map({
      sessionUpdate: 'agent_thought_chunk',
      messageId: 'thought-1',
      content: { type: 'text', text: 'Vou verificar os MCPs disponíveis via' },
    });
    const answer = mapper.map({
      sessionUpdate: 'agent_message_chunk',
      messageId: 'msg-1',
      content: { type: 'text', text: 'Aqui estão os MCPs disponíveis:' },
    });

    expect(thought).toEqual([{ type: 'reasoning-delta', text: 'Vou verificar os MCPs disponíveis via' }]);
    expect(answer).toEqual([{ type: 'text-delta', text: 'Aqui estão os MCPs disponíveis:' }]);
  });

  it('emits only the suffix for agent_message upsert after chunks', () => {
    const mapper = new AcpSessionUpdateMapper(extractText);
    mapper.map({
      sessionUpdate: 'agent_message_chunk',
      messageId: 'msg-1',
      content: { type: 'text', text: 'The cap' },
    });
    expect(
      mapper.map({
        sessionUpdate: 'agent_message',
        messageId: 'msg-1',
        content: [{ type: 'text', text: 'The capital of France' }],
      }),
    ).toEqual([{ type: 'text-delta', text: 'ital of France' }]);
  });

  it('emits reasoning-delta for agent_thought upsert', () => {
    const mapper = new AcpSessionUpdateMapper(extractText);
    expect(
      mapper.map({
        sessionUpdate: 'agent_thought',
        messageId: 'thought-1',
        content: [{ type: 'text', text: 'Need to list available MCP servers.' }],
      }),
    ).toEqual([{ type: 'reasoning-delta', text: 'Need to list available MCP servers.' }]);
  });

  it('maps the first tool_call_update to tool-call and completion to tool-result', () => {
    const mapper = new AcpSessionUpdateMapper(extractText);
    expect(
      mapper.map({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'call-1',
        title: 'list_mcps',
        kind: 'fetch',
        status: 'in_progress',
      }),
    ).toEqual([{ type: 'tool-call', toolCallId: 'call-1', toolName: 'list_mcps', input: { kind: 'fetch', title: 'list_mcps' } }]);

    expect(
      mapper.map({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'call-1',
        status: 'completed',
        content: [{ type: 'content', content: { type: 'text', text: '12 MCPs found' } }],
      }),
    ).toEqual([{ type: 'tool-result', toolCallId: 'call-1', toolName: 'list_mcps', output: '12 MCPs found' }]);
  });
});
