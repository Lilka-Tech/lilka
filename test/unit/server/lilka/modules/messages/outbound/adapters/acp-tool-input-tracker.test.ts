import { describe, expect, it } from 'bun:test';
import { AcpToolInputTracker } from '@/server/lilka/messages/outbound/adapters/acp-tool-input-tracker';

describe('AcpToolInputTracker', () => {
  it('correlates fs/read_text_file arguments with a pending read tool call', () => {
    const tracker = new AcpToolInputTracker();
    tracker.registerToolCall('call-1', 'Read File', 'read', {});

    expect(tracker.observeFsRead({ path: '/tmp/a.ts', line: 12 })).toEqual({
      type: 'tool-call',
      toolCallId: 'call-1',
      toolName: 'Read File',
      input: { path: '/tmp/a.ts', line: 12 },
    });
  });

  it('correlates MCP tool execution with a pending MCP tool call and renames it', () => {
    const tracker = new AcpToolInputTracker();
    tracker.registerToolCall('call-2', 'MCP: tool', 'fetch', {});

    expect(tracker.observeMcpTool('mcp-of-mcps', 'list_mcps', { query: 'finance' })).toEqual({
      type: 'tool-call',
      toolCallId: 'call-2',
      toolName: 'mcp-of-mcps/list_mcps',
      input: { mcp: 'mcp-of-mcps', tool: 'list_mcps', arguments: { query: 'finance' } },
    });
  });

  it('falls back to the generic queue when category-specific matching is unavailable', () => {
    const tracker = new AcpToolInputTracker();
    tracker.registerToolCall('call-3', 'custom_tool', 'other', {});

    expect(tracker.observeWorkspaceTool('list_agencies', {})).toEqual({
      type: 'tool-call',
      toolCallId: 'call-3',
      toolName: 'list_agencies',
      input: { tool: 'list_agencies', arguments: {} },
    });
  });
  for (const provider of ['Cursor', 'Kiro'])
    for (const proxyName of ['execute_tools', 'execute_tool'])
      it(`keeps authoritative ${provider} cross-chat results via ${proxyName} when provider replaces the receipt`, () => {
        const tracker = new AcpToolInputTracker();
        const toolName = provider === 'Cursor' ? `lilka-workspace: ${proxyName}` : `@lilka-workspace/${proxyName}`;
        const args = { name: 'send_message_to_conversation', args: { conversationId: 'target', message: 'Hello' } };
        tracker.registerToolCall(
          'send-call',
          toolName,
          'other',
          provider === 'Cursor' ? { providerIdentifier: 'lilka-workspace', toolName: proxyName, args } : args,
        );
        const output = {
          success: true,
          conversationMessage: {
            sourceConversationId: 'origin',
            sourceConversationTitle: 'Origin',
            targetConversationId: 'target',
            targetConversationTitle: 'Target',
            message: 'Hello',
          },
        };
        const chunks = tracker.observeWorkspaceResult(proxyName, args, output);
        expect(chunks).toEqual([
          { type: 'tool-call', toolCallId: 'send-call', toolName: 'send_message_to_conversation', input: args.args },
          { type: 'tool-result', toolCallId: 'send-call', toolName: 'send_message_to_conversation', output },
        ]);
        expect(tracker.reconcileAuthoritativeResult({ type: 'tool-result', toolCallId: 'send-call', toolName, output: { success: true } })).toEqual(chunks[1]);
        expect(tracker.reconcileAuthoritativeResult({ type: 'tool-call', toolCallId: 'send-call', toolName, input: args })).toMatchObject({
          toolName: 'send_message_to_conversation',
        });
      });

  it('keeps all persisted team member receipts when Cursor summarizes the spawn result', () => {
    const tracker = new AcpToolInputTracker();
    tracker.registerToolCall('team-call', 'lilka-workspace: spawn_subagent_team', 'other', { tasks: [] });
    const output = {
      success: true,
      results: [
        { subagentId: 'child-1', conversationMessage: { message: 'one' } },
        { subagentId: 'child-2', conversationMessage: { message: 'two' } },
      ],
    };
    const chunks = tracker.observeWorkspaceResult('spawn_subagent_team', { tasks: [] }, output);
    expect(chunks[1]).toEqual({ type: 'tool-result', toolCallId: 'team-call', toolName: 'spawn_subagent_team', output });
    expect(
      tracker.reconcileAuthoritativeResult({
        type: 'tool-result',
        toolCallId: 'team-call',
        toolName: 'lilka-workspace: spawn_subagent_team',
        output: { success: true },
      }),
    ).toEqual(chunks[1]);
  });
});
