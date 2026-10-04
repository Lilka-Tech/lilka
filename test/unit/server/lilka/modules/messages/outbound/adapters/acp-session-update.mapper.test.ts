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
  it('keeps a stable MCP tool name when Kiro sends a Running title', () => {
    const mapper = new AcpSessionUpdateMapper(extractText);
    const toolName = '@lilka-workspace/shell_print_work_directory';
    expect(mapper.map({ sessionUpdate: 'tool_call', toolCallId: 'pwd', title: `Running: ${toolName}`, status: 'in_progress' })[0]).toMatchObject({
      type: 'tool-call',
      toolName,
    });
    expect(mapper.map({ sessionUpdate: 'tool_call_update', toolCallId: 'pwd', status: 'completed', rawOutput: 'OK' })).toEqual([
      { type: 'tool-result', toolCallId: 'pwd', toolName, output: 'OK' },
    ]);
  });
  it('maps ACP available commands into a client stream update', () => {
    const mapper = new AcpSessionUpdateMapper(extractText);
    expect(
      mapper.map({
        sessionUpdate: 'available_commands_update',
        availableCommands: [{ name: '/review', description: 'Review changes', input: { hint: 'optional scope' } }],
      }),
    ).toEqual([{ type: 'acp-commands', commands: [{ name: 'review', description: 'Review changes', inputHint: 'optional scope' }] }]);
  });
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

  it('emits only the suffix for agent_thought upsert after chunks', () => {
    const mapper = new AcpSessionUpdateMapper(extractText);
    mapper.map({
      sessionUpdate: 'agent_thought_chunk',
      messageId: 'thought-1',
      content: { type: 'text', text: 'Need to check' },
    });
    expect(
      mapper.map({
        sessionUpdate: 'agent_thought',
        messageId: 'thought-1',
        content: [{ type: 'text', text: 'Need to check MCP servers.' }],
      }),
    ).toEqual([{ type: 'reasoning-delta', text: ' MCP servers.' }]);
  });

  it('maps ACP usage updates with the reported context window', () => {
    const mapper = new AcpSessionUpdateMapper(extractText);
    expect(mapper.map({ sessionUpdate: 'usage_update', used: 105_000, size: 200_000 })).toEqual([
      { type: 'context-usage', usedTokens: 105_000, contextWindow: 200_000, source: 'acp' },
    ]);
    expect(mapper.map({ sessionUpdate: 'usage_update', used: 10 })).toEqual([]);
  });

  it('prefers the structured tool name over a generic MCP title', () => {
    const mapper = new AcpSessionUpdateMapper(extractText);
    expect(
      mapper.map({
        sessionUpdate: 'tool_call',
        toolCallId: 'call-1',
        name: 'mcp-of-mcps/list_mcps',
        title: 'MCP: tool',
        rawInput: { query: 'available servers' },
      }),
    ).toEqual([{ type: 'tool-call', toolCallId: 'call-1', toolName: 'mcp-of-mcps/list_mcps', input: { query: 'available servers' } }]);
  });

  it('derives read input from ACP locations when rawInput is absent', () => {
    const mapper = new AcpSessionUpdateMapper(extractText);
    expect(
      mapper.map({
        sessionUpdate: 'tool_call',
        toolCallId: 'call-1',
        title: 'Read File',
        kind: 'read',
        locations: [{ path: '/tmp/a.ts', line: 4 }],
      }),
    ).toEqual([{ type: 'tool-call', toolCallId: 'call-1', toolName: 'Read File', input: { path: '/tmp/a.ts', line: 4 }, acpKind: 'read' }]);
  });

  it('maps the canonical ACP tool_call and merges its partial completion update', () => {
    const mapper = new AcpSessionUpdateMapper(extractText);
    expect(
      mapper.map({
        sessionUpdate: 'tool_call',
        toolCallId: 'call-1',
        title: 'list_mcps',
        kind: 'fetch',
        status: 'in_progress',
        rawInput: { query: 'available servers' },
      }),
    ).toEqual([{ type: 'tool-call', toolCallId: 'call-1', toolName: 'list_mcps', input: { query: 'available servers' }, acpKind: 'fetch' }]);

    expect(
      mapper.map({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'call-1',
        status: 'completed',
        content: [{ type: 'content', content: { type: 'text', text: '12 MCPs found' } }],
      }),
    ).toEqual([{ type: 'tool-result', toolCallId: 'call-1', toolName: 'list_mcps', output: '12 MCPs found' }]);
  });

  it('keeps compatibility with agents that start a tool using tool_call_update', () => {
    const mapper = new AcpSessionUpdateMapper(extractText);
    expect(
      mapper.map({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'call-1',
        title: 'list_mcps',
        kind: 'fetch',
        status: 'in_progress',
      }),
    ).toEqual([{ type: 'tool-call', toolCallId: 'call-1', toolName: 'list_mcps', input: {}, acpKind: 'fetch' }]);
  });

  it('preserves the original input when a later update changes only the title', () => {
    const mapper = new AcpSessionUpdateMapper(extractText);
    mapper.map({
      sessionUpdate: 'tool_call',
      toolCallId: 'call-1',
      title: 'Reading file',
      rawInput: { path: 'a.ts' },
    });

    expect(mapper.map({ sessionUpdate: 'tool_call_update', toolCallId: 'call-1', title: 'Read a.ts' })).toEqual([
      { type: 'tool-call', toolCallId: 'call-1', toolName: 'Read a.ts', input: { path: 'a.ts' } },
    ]);
  });

  it('does not replace a known tool input with an empty ACP update', () => {
    const mapper = new AcpSessionUpdateMapper(extractText);
    mapper.map({
      sessionUpdate: 'tool_call',
      toolCallId: 'call-1',
      title: 'grep',
      rawInput: { pattern: 'contextWindowCapTokens', path: 'src' },
    });

    expect(mapper.map({ sessionUpdate: 'tool_call_update', toolCallId: 'call-1', title: 'grep', rawInput: {} })).toEqual([
      { type: 'tool-call', toolCallId: 'call-1', toolName: 'grep', input: { pattern: 'contextWindowCapTokens', path: 'src' } },
    ]);
  });

  it('emits both the call and result when the first observed update is already terminal', () => {
    const mapper = new AcpSessionUpdateMapper(extractText);
    expect(
      mapper.map({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'call-1',
        title: 'read_file',
        status: 'completed',
        rawInput: { path: 'a.ts' },
        rawOutput: 'file contents',
      }),
    ).toEqual([
      { type: 'tool-call', toolCallId: 'call-1', toolName: 'read_file', input: { path: 'a.ts' } },
      { type: 'tool-result', toolCallId: 'call-1', toolName: 'read_file', output: 'file contents' },
    ]);
  });
});
