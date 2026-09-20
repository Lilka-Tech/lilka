import { useSyncExternalStore } from 'react';
import type { SubagentState } from '@/client/lilka/types';

interface PublishedSubagents {
  conversationId: string | null;
  subagents: Map<string, SubagentState>;
}

const EMPTY_SUBAGENTS = new Map<string, SubagentState>();
let state: PublishedSubagents = { conversationId: null, subagents: EMPTY_SUBAGENTS };
const subagentsByConversation = new Map<string, Map<string, SubagentState>>();
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function sameSubagents(left: Map<string, SubagentState>, right: Map<string, SubagentState>): boolean {
  if (left.size !== right.size) return false;
  for (const [id, subagent] of left) {
    if (right.get(id) !== subagent) return false;
  }
  return true;
}

export function publishConversationSubagents(conversationId: string | null, subagents: Map<string, SubagentState>): void {
  if (!conversationId) {
    if (state.conversationId === null && state.subagents.size === 0) return;
    state = { conversationId: null, subagents: EMPTY_SUBAGENTS };
    emit();
    return;
  }

  const previous = subagentsByConversation.get(conversationId) ?? EMPTY_SUBAGENTS;
  const retained = subagents.size === 0 ? previous : new Map([...previous, ...subagents]);
  if (retained.size > 0) subagentsByConversation.set(conversationId, retained);
  if (state.conversationId === conversationId && sameSubagents(state.subagents, retained)) return;
  state = { conversationId, subagents: retained };
  emit();
}

export function getRetainedConversationSubagents(conversationId: string): Map<string, SubagentState> {
  return subagentsByConversation.get(conversationId) ?? EMPTY_SUBAGENTS;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): PublishedSubagents {
  return state;
}

export function useConversationSubagents(conversationId: string | null): Map<string, SubagentState> {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  if (!conversationId || snapshot.conversationId !== conversationId) return EMPTY_SUBAGENTS;
  return snapshot.subagents;
}
