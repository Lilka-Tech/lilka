import type { StreamUiToolCall } from './stream-event-state';

export type ConversationProgressPhase =
  | 'cancelling'
  | 'submitting'
  | 'preparing'
  | 'waiting-provider'
  | 'reasoning'
  | 'tool-calling'
  | 'generating'
  | 'awaiting-user'
  | 'compacting'
  | 'finalizing';
export interface ConversationProgress {
  runId?: string;
  conversationId?: string;
  projectId?: string | null;
  startedAt?: string;
  lastEventAt?: string;
  phase: ConversationProgressPhase;
  toolName?: string;
}

/** Only observed backend events advance the factual state; timers never advance phases. */
export function advanceConversationProgress(current: ConversationProgress, event: Record<string, unknown>, tools: StreamUiToolCall[]): ConversationProgress {
  const next = { ...current };
  if (
    typeof event.occurredAt === 'string' &&
    Number.isFinite(Date.parse(event.occurredAt)) &&
    (!next.lastEventAt || Date.parse(event.occurredAt) >= Date.parse(next.lastEventAt))
  )
    next.lastEventAt = event.occurredAt;
  const activeTool = tools.find((tool) => tool.status === 'running');
  const waiting = () => {
    next.phase = activeTool ? 'tool-calling' : 'waiting-provider';
    next.toolName = activeTool?.name;
  };
  if (event.type === 'generation-progress' && (event.phase === 'preparing' || event.phase === 'waiting-provider' || event.phase === 'finalizing')) {
    next.phase = event.phase;
    next.toolName = undefined;
  } else if (event.type === 'acp-user-prompt') next.phase = 'awaiting-user';
  else if (
    event.type === 'acp-user-prompt-resolved' ||
    event.type === 'tool-result' ||
    event.type === 'tool-error' ||
    event.type === 'tool-output-denied' ||
    event.type === 'reasoning-end' ||
    event.type === 'finish-step'
  )
    waiting();
  else if (event.type === 'tool-call' || event.type === 'tool-input-start' || event.type === 'tool-input-delta') {
    next.phase = 'tool-calling';
    next.toolName = typeof event.toolName === 'string' ? event.toolName : activeTool?.name;
  } else if (event.type === 'reasoning-start' || event.type === 'reasoning-delta') next.phase = 'reasoning';
  else if (event.type === 'text-delta' && typeof event.text === 'string' && event.text.length) next.phase = 'generating';
  else if (event.type === 'context-compaction-started') next.phase = 'compacting';
  else if (event.type === 'context-compaction-completed' || event.type === 'context-compaction-failed' || event.type === 'provider-fallback') waiting();
  else if (event.type === 'finish') next.phase = 'finalizing';
  return next;
}
