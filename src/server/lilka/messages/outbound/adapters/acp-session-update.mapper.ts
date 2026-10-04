import type { MessageStreamChunk } from '@/server/shared/types/message-generation.type';

type ExtractTextFn = (value: unknown) => string;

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

  constructor(private readonly extractText: ExtractTextFn) {}

  map(update: unknown): MessageStreamChunk[] {
    if (!update || typeof update !== 'object') return [];
    const candidate = update as Record<string, unknown>;
    const kind = candidate.sessionUpdate;
    if (typeof kind !== 'string') return [];

    const messageId = typeof candidate.messageId === 'string' ? candidate.messageId : 'default';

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
        return [{ type: 'acp-commands', commands: this.mapAvailableCommands(candidate.availableCommands) }];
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
    const usedTokens = typeof candidate.used === 'number' && candidate.used >= 0 ? candidate.used : null;
    const contextWindow = typeof candidate.size === 'number' && candidate.size > 0 ? candidate.size : null;
    if (usedTokens === null || contextWindow === null) return [];
    return [{ type: 'context-usage', usedTokens, contextWindow, source: 'acp' }];
  }

  private appendAgentMessage(messageId: string, delta: string): MessageStreamChunk[] {
    if (!delta) return [];
    const sent = this.agentSentTextByMessageId.get(messageId) ?? '';
    this.agentSentTextByMessageId.set(messageId, sent + delta);
    return [{ type: 'text-delta', text: delta }];
  }

  private upsertAgentMessage(messageId: string, candidate: Record<string, unknown>): MessageStreamChunk[] {
    if (!('content' in candidate)) return [];
    const content = candidate.content;
    if (content === null || (Array.isArray(content) && content.length === 0)) {
      this.agentSentTextByMessageId.set(messageId, '');
      return [];
    }
    const fullText = this.extractText(content);
    return this.emitAgentUpsert(messageId, fullText);
  }

  private emitAgentUpsert(messageId: string, fullText: string): MessageStreamChunk[] {
    const sent = this.agentSentTextByMessageId.get(messageId) ?? '';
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
    this.thoughtSentTextByMessageId.set(messageId, sent + delta);
    return [{ type: 'reasoning-delta', text: delta }];
  }

  private upsertThought(messageId: string, candidate: Record<string, unknown>): MessageStreamChunk[] {
    if (!('content' in candidate)) return [];
    const content = candidate.content;
    if (content === null || (Array.isArray(content) && content.length === 0)) {
      this.thoughtSentTextByMessageId.set(messageId, '');
      return [];
    }
    const fullText = this.extractText(content);
    return this.emitThoughtUpsert(messageId, fullText);
  }

  private emitThoughtUpsert(messageId: string, fullText: string): MessageStreamChunk[] {
    const sent = this.thoughtSentTextByMessageId.get(messageId) ?? '';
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

    const status = typeof candidate.status === 'string' ? candidate.status : 'pending';
    const title = typeof candidate.title === 'string' && candidate.title.trim() ? candidate.title.trim() : null;
    const explicitName = typeof candidate.name === 'string' && candidate.name.trim() ? candidate.name.trim() : null;
    const kind = typeof candidate.kind === 'string' && candidate.kind.trim() ? candidate.kind.trim() : null;
    const knownToolName = this.toolNameByCallId.get(toolCallId);
    const toolName = explicitName ?? title?.replace(/^Running:\s*(@[^\s/]+\/[^\s]+)$/i, '$1') ?? knownToolName ?? kind ?? 'tool';
    const candidateInput = this.extractToolInput(candidate);
    const hasInput = candidateInput !== undefined;
    const knownInput = this.toolInputByCallId.get(toolCallId);
    const input = hasInput ? candidateInput : (knownInput ?? {});
    const chunks: MessageStreamChunk[] = [];

    if (!this.toolCallsSeen.has(toolCallId)) {
      this.toolCallsSeen.add(toolCallId);
      this.toolNameByCallId.set(toolCallId, toolName);
      this.toolInputByCallId.set(toolCallId, input);
      chunks.push({ type: 'tool-call', toolCallId, toolName, input, ...(kind ? { acpKind: kind } : {}) });
    } else if (title || hasInput) {
      this.toolNameByCallId.set(toolCallId, toolName);
      this.toolInputByCallId.set(toolCallId, input);
      chunks.push({ type: 'tool-call', toolCallId, toolName, input, ...(kind ? { acpKind: kind } : {}) });
    }

    if (status === 'completed' || status === 'failed' || status === 'cancelled') {
      const output =
        candidate.rawOutput ?? candidate.output ?? (Array.isArray(candidate.content) ? this.extractText(candidate.content) : { status, title: toolName });
      chunks.push({ type: 'tool-result', toolCallId, toolName, output });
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
      return [{ path, ...(typeof record.line === 'number' ? { line: record.line } : {}) }];
    });
    if (normalized.length === 0) return undefined;
    if (normalized.length === 1) return normalized[0];
    return { locations: normalized };
  }
}
