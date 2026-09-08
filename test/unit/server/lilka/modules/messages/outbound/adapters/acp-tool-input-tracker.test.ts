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
});
