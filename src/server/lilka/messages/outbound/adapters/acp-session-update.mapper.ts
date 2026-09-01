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
      default:
        return [];
    }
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
    const kind = typeof candidate.kind === 'string' && candidate.kind.trim() ? candidate.kind.trim() : null;
    const knownToolName = this.toolNameByCallId.get(toolCallId);
    const toolName = title ?? knownToolName ?? kind ?? 'tool';
    const hasInput = candidate.rawInput !== undefined || candidate.input !== undefined;
    const knownInput = this.toolInputByCallId.get(toolCallId);
    const input = candidate.rawInput ?? candidate.input ?? knownInput ?? { kind: kind ?? 'other', title: title ?? 'tool' };
    const chunks: MessageStreamChunk[] = [];

    if (!this.toolCallsSeen.has(toolCallId)) {
      this.toolCallsSeen.add(toolCallId);
      this.toolNameByCallId.set(toolCallId, toolName);
      this.toolInputByCallId.set(toolCallId, input);
      chunks.push({ type: 'tool-call', toolCallId, toolName, input });
    } else if (title || hasInput) {
      this.toolNameByCallId.set(toolCallId, toolName);
      this.toolInputByCallId.set(toolCallId, input);
      chunks.push({ type: 'tool-call', toolCallId, toolName, input });
    }

    if (status === 'completed' || status === 'failed' || status === 'cancelled') {
      const output =
        candidate.rawOutput ?? candidate.output ?? (Array.isArray(candidate.content) ? this.extractText(candidate.content) : { status, title: toolName });
      chunks.push({ type: 'tool-result', toolCallId, toolName, output });
    }

    return chunks;
  }
}
