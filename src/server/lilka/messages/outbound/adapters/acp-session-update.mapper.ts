import { reserveStreamBytes, runRetentionBudget, StreamCapacityError } from '@/server/shared/helpers/http/stream-resource-budget';
import type { MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import { transcriptRetainedBytes } from '../../domain/services/journal-transcript-retention';

type ExtractTextFn = (value: unknown) => string;

export type AcpUsageCost = {
  amount: number;
  currency: string;
};

/** Parses an optional ACP `{ cost: { amount, currency? } }` field cleanly without altering stream chunks. */
export function extractAcpUsageCost(candidate: unknown): AcpUsageCost | null {
  if (!candidate || typeof candidate !== 'object') return null;
  const rawCost = (candidate as Record<string, unknown>).cost;
  if (!rawCost || typeof rawCost !== 'object') return null;
  const cost = rawCost as Record<string, unknown>;
  if (typeof cost.amount !== 'number' || !Number.isFinite(cost.amount) || cost.amount < 0) return null;
  const currency = typeof cost.currency === 'string' && cost.currency.trim() ? cost.currency.trim().toUpperCase() : 'USD';
  return { amount: cost.amount, currency };
}

/** Current map entries own credit; emitted terminal inputs transfer on the next
 * map call, after the caller has consumed the prior returned chunk batch. */
export class AcpMapperRetention {
  private readonly entries = new Map<string, { bytes: number; release: () => void }>();
  private readonly returned: Array<{ bytes: number; release: () => void }> = [];
  private bytes = 0;
  constructor(readonly maxBytes = 4 * 1024 * 1024) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 4 * 1024 * 1024) throw new Error('JOURNAL_TRANSCRIPT_ACP_MAPPER_CAPACITY');
  }
  replace(key: string, value: unknown): void {
    const bytes = transcriptRetainedBytes(value),
      previous = this.entries.get(key);
    if (this.bytes - (previous?.bytes ?? 0) + bytes > this.maxBytes) throw new StreamCapacityError('JOURNAL_TRANSCRIPT_ACP_MAPPER_CAPACITY');
    const release = reserveStreamBytes(runRetentionBudget, bytes);
    this.entries.set(key, { bytes, release });
    previous?.release();
    this.bytes += bytes - (previous?.bytes ?? 0);
  }
  retire(key: string): void {
    const previous = this.entries.get(key);
    if (previous) {
      this.entries.delete(key);
      this.returned.push(previous);
    }
  }
  settleReturned(): void {
    for (const previous of this.returned.splice(0)) {
      previous.release();
      this.bytes -= previous.bytes;
    }
  }
  snapshot() {
    return {
      usedBytes: this.bytes,
      maxBytes: this.maxBytes,
      entries: this.entries.size,
      returned: this.returned.length,
    };
  }
  clear(): void {
    for (const value of this.entries.values()) value.release();
    this.entries.clear();
    this.settleReturned();
    this.bytes = 0;
  }
}
/**
 * Maps ACP `session/update` payloads (v1 chunks + v2 whole-message upserts) into Lilka stream chunks.
 * Keeps per-`messageId` sent text so upserts can emit only the suffix the UI has not seen yet.
 */
export class AcpSessionUpdateMapper {
  private readonly agentSentTextByMessageId = new Map<string, string>();
  private readonly thoughtSentTextByMessageId = new Map<string, string>();
  private readonly toolCallsSeen = new Set<string>();
  private readonly toolNameByCallId = new Map<string, string>();
  private readonly toolInputByCallId = new Map<string, unknown>();

  constructor(
    private readonly extractText: ExtractTextFn,
    private readonly retention?: AcpMapperRetention,
    private readonly onUsageCost?: (cost: AcpUsageCost) => void,
  ) {}

  close(): void {
    this.agentSentTextByMessageId.clear();
    this.thoughtSentTextByMessageId.clear();
    this.toolCallsSeen.clear();
    this.toolNameByCallId.clear();
    this.toolInputByCallId.clear();
    this.retention?.clear();
  }
  map(update: unknown): MessageStreamChunk[] {
    this.retention?.settleReturned();
    if (!update || typeof update !== 'object') return [];
    const candidate = update as Record<string, unknown>;
    const kind = candidate.sessionUpdate;
    if (typeof kind !== 'string') return [];

    const messageId = typeof candidate.messageId === 'string' ? candidate.messageId : 'default';
    if (
      messageId.length > 512 ||
      (this.agentSentTextByMessageId.size + this.thoughtSentTextByMessageId.size >= 10000 &&
        !this.agentSentTextByMessageId.has(messageId) &&
        !this.thoughtSentTextByMessageId.has(messageId))
    )
      throw new Error('JOURNAL_TRANSCRIPT_ACP_MESSAGE_METADATA_CAPACITY');

    switch (kind) {
      case 'agent_message_chunk':
      case 'agent_message_delta':
        return this.appendAgentMessage(messageId, this.extractText(candidate.content));
      case 'agent_message':
        return this.upsertAgentMessage(messageId, candidate);
      case 'agent_thought_chunk':
        return this.appendThought(messageId, this.extractText(candidate.content));
      case 'agent_thought':
        return this.upsertThought(messageId, candidate);
      case 'tool_call':
      case 'tool_call_update':
        return this.mapToolCallUpdate(candidate);
      case 'usage_update':
        return this.mapUsageUpdate(candidate);
      case 'available_commands_update':
        return [
          {
            type: 'acp-commands',
            commands: this.mapAvailableCommands(candidate.availableCommands),
          },
        ];
      default:
        return [];
    }
  }

  private mapAvailableCommands(raw: unknown): Array<{ name: string; description: string; inputHint?: string | null }> {
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((item) => {
      if (!item || typeof item !== 'object') return [];
      const command = item as Record<string, unknown>;
      const name = typeof command.name === 'string' ? command.name.trim().replace(/^\/+/, '') : '';
      if (!name) return [];
      const input = command.input && typeof command.input === 'object' ? (command.input as Record<string, unknown>) : null;
      return [
        {
          name,
          description: typeof command.description === 'string' ? command.description.trim() : '',
          inputHint: typeof input?.hint === 'string' ? input.hint.trim() : null,
        },
      ];
    });
  }

  private mapUsageUpdate(candidate: Record<string, unknown>): MessageStreamChunk[] {
    const cost = extractAcpUsageCost(candidate);
    if (cost) this.onUsageCost?.(cost);
    const usedTokens = typeof candidate.used === 'number' && candidate.used >= 0 ? candidate.used : null;
    const contextWindow = typeof candidate.size === 'number' && candidate.size > 0 ? candidate.size : null;
    if (usedTokens === null || contextWindow === null) return [];
    return [{ type: 'context-usage', usedTokens, contextWindow, source: 'acp' }];
  }

  private appendAgentMessage(messageId: string, delta: string): MessageStreamChunk[] {
    if (!delta) return [];
    const sent = this.agentSentTextByMessageId.get(messageId) ?? '';
    this.retention?.replace(`agent:${messageId}`, { messageId, sent, delta });
    this.agentSentTextByMessageId.set(messageId, sent + delta);
    return [{ type: 'text-delta', text: delta }];
  }

  private upsertAgentMessage(messageId: string, candidate: Record<string, unknown>): MessageStreamChunk[] {
    if (!('content' in candidate)) return [];
    const content = candidate.content;
    if (content === null || (Array.isArray(content) && content.length === 0)) {
      this.retention?.replace(`agent:${messageId}`, {
        messageId,
        fullText: '',
      });
      this.agentSentTextByMessageId.set(messageId, '');
      return [];
    }
    const fullText = this.extractText(content);
    return this.emitAgentUpsert(messageId, fullText);
  }

  private emitAgentUpsert(messageId: string, fullText: string): MessageStreamChunk[] {
    const sent = this.agentSentTextByMessageId.get(messageId) ?? '';
    this.retention?.replace(`agent:${messageId}`, { messageId, fullText });
    this.agentSentTextByMessageId.set(messageId, fullText);
    if (!fullText) return [];
    if (!sent) return [{ type: 'text-delta', text: fullText }];
    if (fullText.startsWith(sent)) {
      const delta = fullText.slice(sent.length);
      return delta ? [{ type: 'text-delta', text: delta }] : [];
    }
    // Whole-message replacement: emit full text so the client can reconcile via prefix dedupe.
    return [{ type: 'text-delta', text: fullText }];
  }

  private appendThought(messageId: string, delta: string): MessageStreamChunk[] {
    if (!delta) return [];
    const sent = this.thoughtSentTextByMessageId.get(messageId) ?? '';
    this.retention?.replace(`thought:${messageId}`, { messageId, sent, delta });
    this.thoughtSentTextByMessageId.set(messageId, sent + delta);
    return [{ type: 'reasoning-delta', text: delta }];
  }

  private upsertThought(messageId: string, candidate: Record<string, unknown>): MessageStreamChunk[] {
    if (!('content' in candidate)) return [];
    const content = candidate.content;
    if (content === null || (Array.isArray(content) && content.length === 0)) {
      this.retention?.replace(`thought:${messageId}`, {
        messageId,
        fullText: '',
      });
      this.thoughtSentTextByMessageId.set(messageId, '');
      return [];
    }
    const fullText = this.extractText(content);
    return this.emitThoughtUpsert(messageId, fullText);
  }

  private emitThoughtUpsert(messageId: string, fullText: string): MessageStreamChunk[] {
    const sent = this.thoughtSentTextByMessageId.get(messageId) ?? '';
    this.retention?.replace(`thought:${messageId}`, { messageId, fullText });
    this.thoughtSentTextByMessageId.set(messageId, fullText);
    if (!fullText) return [];
    if (!sent) return [{ type: 'reasoning-delta', text: fullText }];
    if (fullText.startsWith(sent)) {
      const delta = fullText.slice(sent.length);
      return delta ? [{ type: 'reasoning-delta', text: delta }] : [];
    }
    return [{ type: 'reasoning-delta', text: fullText }];
  }

  private mapToolCallUpdate(candidate: Record<string, unknown>): MessageStreamChunk[] {
    const toolCallId = typeof candidate.toolCallId === 'string' ? candidate.toolCallId : null;
    if (!toolCallId) return [];
    if (toolCallId.length > 512) throw new Error('JOURNAL_TRANSCRIPT_ACP_TOOL_METADATA_CAPACITY');

    const status = typeof candidate.status === 'string' ? candidate.status : 'pending';
    const title = typeof candidate.title === 'string' && candidate.title.trim() ? candidate.title.trim() : null;
    const explicitName = typeof candidate.name === 'string' && candidate.name.trim() ? candidate.name.trim() : null;
    const kind = typeof candidate.kind === 'string' && candidate.kind.trim() ? candidate.kind.trim() : null;
    const knownToolName = this.toolNameByCallId.get(toolCallId);
    const toolName = explicitName ?? title?.replace(/^Running:\s*(@[^\s/]+\/[^\s]+)$/i, '$1') ?? knownToolName ?? kind ?? 'tool';
    if (this.toolCallsSeen.size >= 10000 && !this.toolCallsSeen.has(toolCallId)) throw new Error('JOURNAL_TRANSCRIPT_ACP_TOOL_METADATA_CAPACITY');
    const candidateInput = this.extractToolInput(candidate);
    const hasInput = candidateInput !== undefined;
    const knownInput = this.toolInputByCallId.get(toolCallId);
    const input = hasInput ? candidateInput : (knownInput ?? {});
    this.retention?.replace(`tool:${toolCallId}`, { toolCallId, toolName });
    this.retention?.replace(`input:${toolCallId}`, { input });
    const chunks: MessageStreamChunk[] = [];

    if (!this.toolCallsSeen.has(toolCallId)) {
      this.toolCallsSeen.add(toolCallId);
      this.toolNameByCallId.set(toolCallId, toolName);
      this.toolInputByCallId.set(toolCallId, input);
      chunks.push({
        type: 'tool-call',
        toolCallId,
        toolName,
        input,
        ...(kind ? { acpKind: kind } : {}),
      });
    } else if (title || hasInput) {
      this.toolNameByCallId.set(toolCallId, toolName);
      this.toolInputByCallId.set(toolCallId, input);
      chunks.push({
        type: 'tool-call',
        toolCallId,
        toolName,
        input,
        ...(kind ? { acpKind: kind } : {}),
      });
    }

    if (status === 'completed' || status === 'failed' || status === 'cancelled') {
      const output =
        candidate.rawOutput ?? candidate.output ?? (Array.isArray(candidate.content) ? this.extractText(candidate.content) : { status, title: toolName });
      chunks.push({ type: 'tool-result', toolCallId, toolName, output });
    }

    if (status === 'completed' || status === 'failed' || status === 'cancelled') {
      this.toolInputByCallId.delete(toolCallId);
      this.retention?.retire(`input:${toolCallId}`);
    }
    return chunks;
  }

  private extractToolInput(candidate: Record<string, unknown>): unknown | undefined {
    const direct = candidate.rawInput ?? candidate.raw_input ?? candidate.input ?? candidate.arguments ?? candidate.parameters;
    if (direct !== undefined && direct !== null) {
      if (typeof direct === 'string') return direct.trim() ? direct : undefined;
      if (typeof direct === 'object' && !Array.isArray(direct)) {
        return Object.keys(direct as Record<string, unknown>).length > 0 ? direct : undefined;
      }
      return direct;
    }

    const locations = candidate.locations;
    if (!Array.isArray(locations) || locations.length === 0) return undefined;

    const normalized = locations.flatMap((item) => {
      if (!item || typeof item !== 'object') return [];
      const record = item as Record<string, unknown>;
      const path = typeof record.path === 'string' ? record.path : null;
      if (!path) return [];
      return [
        {
          path,
          ...(typeof record.line === 'number' ? { line: record.line } : {}),
        },
      ];
    });
    if (normalized.length === 0) return undefined;
    if (normalized.length === 1) return normalized[0];
    return { locations: normalized };
  }
}
