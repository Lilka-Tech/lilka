import { Injectable } from '@nestjs/common';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { FALLBACK_CONTINUATION_PROMPT } from '@/server/shared/prompts/fallback-continuation.prompt';
import type { FallbackContinuationHandoff, StoredStreamPart } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { MessageEntity } from '../entities/message.entity';
import { mergeReasoningStreamParts, narrativePartText } from './stream-part-coalescence';

const MAX_EXECUTION_PARTS_CHARS = 12_000;

export type FallbackContinuationState = {
  partialText: string;
  partialStreamParts: StoredStreamPart[];
  failedBackends: Array<{ name: string; type: 'acp' | 'model'; reason: string }>;
};

@Injectable()
export class FallbackContinuationService {
  createEmpty(): FallbackContinuationState {
    return { partialText: '', partialStreamParts: [], failedBackends: [] };
  }

  mergeAttempt(
    state: FallbackContinuationState,
    partialText: string,
    partialStreamParts: StoredStreamPart[],
    failedBackend: { name: string; type: 'acp' | 'model'; reason: string },
  ): FallbackContinuationState {
    return {
      partialText: `${state.partialText}${partialText}`,
      partialStreamParts: [...state.partialStreamParts, ...partialStreamParts],
      failedBackends: [...state.failedBackends, failedBackend],
    };
  }

  toHandoff(state: FallbackContinuationState): FallbackContinuationHandoff | undefined {
    if (!state.partialText.trim() && state.partialStreamParts.length === 0) return undefined;
    return {
      partialText: state.partialText,
      partialStreamParts: mergeReasoningStreamParts(state.partialStreamParts),
      failedBackends: state.failedBackends,
    };
  }

  appendToConversationContext(existingContext: string | undefined, handoff: FallbackContinuationHandoff | undefined): string | undefined {
    if (!handoff) return existingContext?.trim() || undefined;
    const formatted = this.formatHandoffContext(handoff);
    const base = existingContext?.trim();
    return base ? `${base}\n\n${formatted}` : formatted;
  }

  prependHandoffHistory(history: MessageEntity[], handoff: FallbackContinuationHandoff | undefined): MessageEntity[] {
    const cleaned = history.filter((entry) => !String(entry.id ?? '').startsWith('handoff:'));
    const synthetic = this.createSyntheticHandoffMessage(handoff);
    return synthetic ? [...cleaned, synthetic] : cleaned;
  }

  createSyntheticHandoffMessage(handoff: FallbackContinuationHandoff | undefined): MessageEntity | null {
    if (!handoff || (!handoff.partialText.trim() && handoff.partialStreamParts.length === 0)) return null;
    const message = new MessageEntity();
    message.id = `handoff:${handoff.failedBackends.map((entry) => entry.name).join('->')}` as UUID;
    message.role = MessageRole.ASSISTANT;
    message.content = handoff.partialText;
    message.output = handoff.partialText;
    message.streamParts = handoff.partialStreamParts;
    message.createdAt = new Date();
    return message;
  }

  private formatHandoffContext(handoff: FallbackContinuationHandoff): string {
    const sections = [FALLBACK_CONTINUATION_PROMPT];
    if (handoff.failedBackends.length > 0) {
      const failures = handoff.failedBackends.map((entry) => `- ${entry.name} (${entry.type}): ${entry.reason}`).join('\n');
      sections.push(`Failed providers:\n${failures}`);
    }
    const reasoning = handoff.partialStreamParts
      .filter((part) => part.type === 'reasoning-delta' || part.type === 'reasoning')
      .map((part) => narrativePartText(part))
      .join('');
    if (reasoning.trim()) sections.push(`Reasoning so far:\n${reasoning.trim()}`);
    if (handoff.partialText.trim()) sections.push(`Assistant response so far:\n${handoff.partialText.trim()}`);
    const executionParts = handoff.partialStreamParts.filter((part) => part.type === 'tool-call' || part.type === 'tool-result' || part.type === 'tool-error');
    if (executionParts.length > 0) {
      sections.push(`Execution parts:\n${this.formatExecutionParts(executionParts)}`);
    }
    return sections.join('\n\n');
  }

  private formatExecutionParts(executionParts: StoredStreamPart[]): string {
    const serialized = JSON.stringify(executionParts, null, 2);
    if (serialized.length <= MAX_EXECUTION_PARTS_CHARS) return serialized;
    const tail = executionParts.slice(-Math.max(1, Math.ceil(executionParts.length / 2)));
    const tailSerialized = JSON.stringify(tail, null, 2);
    if (tailSerialized.length <= MAX_EXECUTION_PARTS_CHARS) {
      return `${tailSerialized}\n… [truncated: showing last ${tail.length} of ${executionParts.length} parts]`;
    }
    return `${tailSerialized.slice(0, MAX_EXECUTION_PARTS_CHARS)}… [truncated: ${executionParts.length} parts]`;
  }
}
