import { randomUUID } from 'node:crypto';
import { reserveStreamBytes, runRetentionBudget, StreamCapacityError } from '@/server/shared/helpers/http/stream-resource-budget';
import type { MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import { transcriptRetainedBytes } from '../../domain/services/journal-transcript-retention';

type ToolMeta = {
  toolName: string;
  kind?: string;
  input?: unknown;
};

const DELIVERY_WORKSPACE_TOOLS = new Set(['send_message_to_conversation', 'message_subagent', 'spawn_subagent', 'spawn_subagent_team']);
const PROXY_ARG_KEYS = ['args', 'arguments', 'parameters'] as const;

function hasConversationMessage(value: unknown): boolean {
  return Boolean(value && typeof value === 'object' && (value as Record<string, unknown>).conversationMessage);
}

function hasConversationDelivery(output: unknown): boolean {
  if (!output || typeof output !== 'object') return false;
  const record = output as Record<string, unknown>;
  if (record.conversationMessage) return true;
  return Array.isArray(record.results) && record.results.some(hasConversationMessage);
}

function isProxyWorkspaceCall(toolName: string, args: Record<string, unknown>): boolean {
  if (typeof args.name !== 'string') return false;
  if (toolName === 'execute_tool') return true;
  return toolName === 'execute_tools' && args.code_mode !== true;
}

function readProxyArguments(input: Record<string, unknown> | undefined, fallback: unknown): unknown {
  if (!input) return fallback;
  const key = PROXY_ARG_KEYS.find((candidate) => input[candidate] !== undefined && input[candidate] !== null);
  return key !== undefined ? input[key] : fallback;
}

function resolveWorkspaceCallTarget(toolName: string, args: Record<string, unknown>): { effectiveName: string; publicArgs: unknown } | null {
  const isProxy = isProxyWorkspaceCall(toolName, args);
  const effectiveName = isProxy ? (args.name as string) : toolName;
  if (!DELIVERY_WORKSPACE_TOOLS.has(effectiveName)) return null;
  const publicArgs = isProxy ? readProxyArguments(args, {}) : args;
  return { effectiveName, publicArgs };
}

function matchesObservedWorkspaceArgs(meta: ToolMeta, rawArgsJson: string, publicArgsJson: string): boolean {
  const input = meta.input as Record<string, unknown> | undefined;
  const observed = readProxyArguments(input, input);
  const observedJson = JSON.stringify(observed);
  return observedJson === rawArgsJson || observedJson === publicArgsJson;
}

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
  private readonly authoritative = new Map<string, { toolName: string; output: unknown }>();
  private readonly pendingByCategory = new Map<string, string[]>();
  private readonly metaByCallId = new Map<string, ToolMeta>();

  private readonly leases = new Map<string, { bytes: number; release: () => void }>();
  private retainedBytes = 0;
  constructor(private readonly bounded = false) {}
  private retain(key: string, value: unknown): void {
    if (!this.bounded) return;
    const bytes = transcriptRetainedBytes(value),
      previous = this.leases.get(key);
    if (this.retainedBytes - (previous?.bytes ?? 0) + bytes > 4 * 1024 * 1024) throw new StreamCapacityError('JOURNAL_TRANSCRIPT_ACP_TOOL_METADATA_CAPACITY');
    const release = reserveStreamBytes(runRetentionBudget, bytes);
    this.leases.set(key, { bytes, release });
    previous?.release();
    this.retainedBytes += bytes - (previous?.bytes ?? 0);
  }
  reset(): void {
    this.authoritative.clear();
    this.pendingByCategory.clear();
    this.metaByCallId.clear();
    for (const lease of this.leases.values()) lease.release();
    this.leases.clear();
    this.retainedBytes = 0;
  }
  registerToolCall(toolCallId: string, toolName: string, kind: string | undefined, input: unknown): void {
    if (this.metaByCallId.size >= 10000 && !this.metaByCallId.has(toolCallId)) throw new Error('JOURNAL_TRANSCRIPT_ACP_TOOL_METADATA_CAPACITY');
    this.retain(`meta:${toolCallId}`, { toolCallId, toolName, kind, input });
    this.metaByCallId.set(toolCallId, { toolName, kind, input });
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

  observeWorkspaceResult(toolName: string, args: Record<string, unknown>, output: unknown): MessageStreamChunk[] {
    if (!hasConversationDelivery(output)) return [];
    const target = resolveWorkspaceCallTarget(toolName, args);
    if (!target) return [];
    const toolCallId = this.resolveWorkspaceResultCallId(toolName, target.effectiveName, args, target.publicArgs);
    this.retain(`result:${toolCallId}`, { toolCallId, toolName: target.effectiveName, output });
    this.authoritative.set(toolCallId, { toolName: target.effectiveName, output });
    return [
      { type: 'tool-call', toolCallId, toolName: target.effectiveName, input: target.publicArgs },
      { type: 'tool-result', toolCallId, toolName: target.effectiveName, output },
    ];
  }

  private resolveWorkspaceResultCallId(toolName: string, effectiveName: string, args: Record<string, unknown>, publicArgs: unknown): string {
    const matches = this.findUnclaimedWorkspaceCalls(toolName, effectiveName);
    const rawArgsJson = JSON.stringify(args);
    const publicArgsJson = JSON.stringify(publicArgs);
    const exact = matches.find(([, meta]) => matchesObservedWorkspaceArgs(meta, rawArgsJson, publicArgsJson));
    if (exact) return exact[0];
    const latest = matches.at(-1);
    return latest ? latest[0] : `workspace-result-${randomUUID()}`;
  }

  private findUnclaimedWorkspaceCalls(toolName: string, effectiveName: string): Array<[string, ToolMeta]> {
    return [...this.metaByCallId].filter(
      ([id, meta]) => !this.authoritative.has(id) && (meta.toolName.includes(toolName) || meta.toolName.includes(effectiveName)),
    );
  }

  reconcileAuthoritativeResult(chunk: MessageStreamChunk): MessageStreamChunk {
    if (chunk.type !== 'tool-call' && chunk.type !== 'tool-result') return chunk;
    const result = chunk.toolCallId ? this.authoritative.get(chunk.toolCallId) : undefined;
    if (!result) return chunk;
    return chunk.type === 'tool-result' ? { ...chunk, toolName: result.toolName, output: result.output } : { ...chunk, toolName: result.toolName };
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
