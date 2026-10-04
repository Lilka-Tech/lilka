import type { ConversationContextCheckpoint, DomainLanguageModelUsage } from '@/server/shared/types/message-generation.type';

type ContextMessage = {
  id?: string;
  role?: string;
  content?: unknown;
  output?: string | null;
  contextExcluded?: boolean;
  streamParts?: Array<{ type: string; [key: string]: unknown }> | null;
  usage?: DomainLanguageModelUsage | null;
};

type ContextUsage = DomainLanguageModelUsage & { estimated?: boolean };

function validTokens(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function hasConsumption(usage: DomainLanguageModelUsage | null | undefined): boolean {
  return validTokens(usage?.inputTokens) || validTokens(usage?.promptTokens) || validTokens(usage?.totalTokens);
}

function textTokens(value: unknown): number {
  if (value == null) return 0;
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return Math.ceil(text.length / 2.4);
}

function messageTokens(message: ContextMessage): number {
  // Tool payloads may be stored separately from the response text. Count them,
  // but do not count the duplicate persisted text-delta events a second time.
  const tools = message.streamParts?.filter((part) => part.type === 'tool-call' || part.type === 'tool-result');
  return textTokens(message.output || message.content) + textTokens(tools?.length ? tools : null) + textTokens(message.role);
}

/** Provider measurements take priority. ACP providers without usage updates get
 * an explicitly estimated retained-history count, never an invented capacity. */
export function resolveChatContextUsage({
  messages,
  streaming,
  checkpoints = [],
}: {
  messages: ContextMessage[];
  streaming?: { text?: string; usage?: DomainLanguageModelUsage | null; contextCheckpoints?: ConversationContextCheckpoint[] } | null;
  checkpoints?: ConversationContextCheckpoint[];
}): ContextUsage | null {
  if (streaming?.usage && hasConsumption(streaming.usage)) {
    return {
      ...streaming.usage,
      inputTokens: streaming.usage.inputTokens ?? streaming.usage.promptTokens ?? streaming.usage.totalTokens,
    };
  }
  const latestCheckpoint = [...checkpoints, ...(streaming?.contextCheckpoints ?? [])].sort((a, b) => a.version - b.version).at(-1);
  const coveredIds = new Set(latestCheckpoint?.sourceMessageIds ?? []);
  const active = messages.filter((message) => !message.contextExcluded && (!message.id || !coveredIds.has(message.id)));
  const latest = active.at(-1);
  const hasLiveText = Boolean(streaming?.text);
  if (!hasLiveText && latest?.role === 'assistant' && latest.usage && hasConsumption(latest.usage)) {
    return {
      ...latest.usage,
      inputTokens: latest.usage.inputTokens ?? latest.usage.promptTokens ?? latest.usage.totalTokens,
    };
  }
  const previousIndex = active.findLastIndex((message) => hasConsumption(message.usage));
  const previous = previousIndex >= 0 ? active[previousIndex].usage : null;
  const estimate = textTokens(latestCheckpoint?.summary) + active.reduce((sum, message) => sum + messageTokens(message), 0) + textTokens(streaming?.text);
  // A previous provider report also accounts for hidden system/tool context.
  // Retain it as a baseline and add only messages created since that report.
  const previousTokens = previous?.inputTokens ?? previous?.promptTokens ?? previous?.totalTokens ?? 0;
  const baseline = previousTokens + active.slice(previousIndex + 1).reduce((sum, message) => sum + messageTokens(message), 0) + textTokens(streaming?.text);
  if (!estimate && !previous && !streaming?.usage) return null;
  return {
    ...previous,
    ...streaming?.usage,
    inputTokens: Math.max(estimate, previous ? baseline : 0),
    estimated: true,
  };
}
