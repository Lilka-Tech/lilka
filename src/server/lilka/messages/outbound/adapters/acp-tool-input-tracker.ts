import type { MessageStreamChunk } from '@/server/shared/types/message-generation.type';

type ToolMeta = {
  toolName: string;
  kind?: string;
};

function hasMeaningfulInput(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === 'string') return value.trim().length > 0 && value.trim() !== '{}' && value.trim() !== 'null';
  if (typeof value === 'object' && !Array.isArray(value)) return Object.keys(value as Record<string, unknown>).length > 0;
  return true;
}

/**
 * Correlates ACP `tool_call_update` events (often title-only from Cursor) with
 * arguments Lilka observes while executing fs/terminal/workspace/MCP bridges.
 */
export class AcpToolInputTracker {
  private readonly pendingByCategory = new Map<string, string[]>();
  private readonly metaByCallId = new Map<string, ToolMeta>();

  registerToolCall(toolCallId: string, toolName: string, kind: string | undefined, input: unknown): void {
    this.metaByCallId.set(toolCallId, { toolName, kind });
    if (hasMeaningfulInput(input)) return;

    const category = this.categoryFor(toolName, kind);
    const queue = this.pendingByCategory.get(category) ?? [];
    queue.push(toolCallId);
    this.pendingByCategory.set(category, queue);
  }

  observeFsRead(params: Record<string, unknown> | undefined): MessageStreamChunk | null {
    const path = typeof params?.path === 'string' ? params.path : undefined;
    if (!path) return null;
    const input: Record<string, unknown> = { path };
    if (typeof params?.line === 'number') input.line = params.line;
    if (typeof params?.limit === 'number') input.limit = params.limit;
    return this.attachInput('read', input);
  }

  observeFsWrite(params: Record<string, unknown> | undefined): MessageStreamChunk | null {
    const path = typeof params?.path === 'string' ? params.path : undefined;
    if (!path) return null;
    const input: Record<string, unknown> = { path };
    if (typeof params?.content === 'string') input.contentLength = params.content.length;
    return this.attachInput('edit', input);
  }

  observeTerminalCreate(params: Record<string, unknown> | undefined): MessageStreamChunk | null {
    const command = typeof params?.command === 'string' ? params.command : undefined;
    if (!command) return null;
    const args = Array.isArray(params?.args) ? params.args.filter((arg): arg is string => typeof arg === 'string') : [];
    const input: Record<string, unknown> = { command, ...(args.length ? { args } : {}) };
    if (typeof params?.cwd === 'string') input.cwd = params.cwd;
    return this.attachInput('execute', input);
  }

  observeWorkspaceTool(toolName: string, args: Record<string, unknown>): MessageStreamChunk | null {
    return this.attachInput('workspace', { tool: toolName, arguments: args }, toolName);
  }

  observeMcpTool(mcpName: string, toolName: string, args: Record<string, unknown>): MessageStreamChunk | null {
    const displayName = `${mcpName}/${toolName}`;
    return this.attachInput('mcp', { mcp: mcpName, tool: toolName, arguments: args }, displayName);
  }

  private attachInput(category: string, input: Record<string, unknown>, toolNameHint?: string): MessageStreamChunk | null {
    const toolCallId = this.dequeue(category) ?? this.dequeue('generic');
    if (!toolCallId) return null;
    const meta = this.metaByCallId.get(toolCallId);
    return {
      type: 'tool-call',
      toolCallId,
      toolName: toolNameHint ?? meta?.toolName ?? 'tool',
      input,
    };
  }

  private dequeue(category: string): string | undefined {
    const queue = this.pendingByCategory.get(category);
    if (!queue?.length) return undefined;
    const toolCallId = queue.shift();
    if (!queue.length) this.pendingByCategory.delete(category);
    return toolCallId;
  }

  private categoryFor(toolName: string, kind: string | undefined): string {
    const normalizedKind = kind?.trim().toLowerCase();
    if (normalizedKind === 'read') return 'read';
    if (normalizedKind === 'edit' || normalizedKind === 'delete' || normalizedKind === 'move') return 'edit';
    if (normalizedKind === 'execute') return 'execute';
    if (normalizedKind === 'search') return 'search';
    if (normalizedKind === 'fetch') return 'mcp';

    const normalizedTitle = toolName.trim().toLowerCase();
    if (normalizedTitle.includes('read file') || normalizedTitle === 'read') return 'read';
    if (normalizedTitle.includes('write') || normalizedTitle.includes('edit')) return 'edit';
    if (normalizedTitle.includes('grep') || normalizedTitle.includes('search')) return 'search';
    if (normalizedTitle.startsWith('mcp:') || normalizedTitle.includes('mcp')) return 'mcp';

    return 'generic';
  }
}
