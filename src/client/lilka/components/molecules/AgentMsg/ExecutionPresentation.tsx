import { createContext, type ReactNode, useContext } from 'react';
import { Text } from '@/client/lilka/components/ui/text';
import { usePresentationDisclosure } from '@/client/lilka/contexts/ConversationPresentationContext';
import { t as uiText } from '@/client/lilka/i18n';
import type { AgentMsgPart } from './AgentMsg.helpers';
import styles from './ExecutionPresentation.module.css';
import {
  isPromotedExplorationDossierPart,
  isPromotedFileEditPart,
  isPromotedInlineDelegationPart,
  isPromotedSecretRequestPart,
} from './tool-action-summary.helpers';

export { ToolPresentationSecretsContext } from './tool-presentation-secrets-context';
export const ExecutionDisclosureKeysContext = createContext<ReadonlyMap<AgentMsgPart, string> | undefined>(undefined);
export const ExecutionDisclosureDefaultContext = createContext<boolean | undefined>(undefined);
export const ExecutionDisclosureContext = createContext<string | undefined>(undefined);
export function useExecutionDisclosure(defaultOpen = false) {
  const inheritedDefault = useContext(ExecutionDisclosureDefaultContext);
  return usePresentationDisclosure(useContext(ExecutionDisclosureContext), inheritedDefault ?? defaultOpen);
}
export function partDisclosureId(part: AgentMsgPart, index: number): string {
  if (part.type === 'activity' && (part.activity.kind === 'cognitive-operation' || part.activity.kind === 'action-surface'))
    return `cognitive:${part.activity.id}`;
  return part.type === 'tool-call' ? `tool:${part.toolCall.id ?? index}` : `${part.type}:${index}`;
}
export function requiresAttention(part: AgentMsgPart): boolean {
  if (part.type === 'acp-user-prompt') return !part.resolved && (part.prompt.status === 'pending' || part.prompt.status === 'submitting');
  if (part.type === 'activity') return part.activity.status === 'error';
  if (part.type !== 'tool-call') return false;
  return part.toolCall.awaitingConfirmation || part.toolCall.status === 'denied';
}

function isActivityEligible(part: AgentMsgPart): boolean {
  // Keep `reasoning` as an independent first-class sibling block so thinking is
  // never mislabeled as a tool command or visually nested above tool calls.
  return part.type === 'tool-call' || part.type === 'activity';
}

export type ExecutionRenderSegment =
  | { kind: 'foreground'; part: AgentMsgPart; index: number }
  | { kind: 'activity'; parts: AgentMsgPart[]; startIndex: number };

/** Action Surface telemetry must never interrupt a streamed sentence or Markdown block. */
export function coalesceActionSurfaceText(parts: AgentMsgPart[]): AgentMsgPart[] {
  const result: AgentMsgPart[] = [];
  const buffered: { text: Extract<AgentMsgPart, { type: 'text' }> | null } = { text: null };
  let activity: AgentMsgPart[] = [];
  const flush = () => {
    result.push(...activity);
    if (buffered.text) result.push(buffered.text);
    activity = [];
    buffered.text = null;
  };
  for (const part of parts) {
    if (part.type === 'activity' && part.activity.kind === 'action-surface' && !requiresAttention(part)) {
      activity.push(part);
    } else if (part.type === 'text') {
      if (buffered.text && (buffered.text.agentName !== part.agentName || buffered.text.stepName !== part.stepName)) flush();
      buffered.text = buffered.text ? { ...buffered.text, text: buffered.text.text + part.text } : part;
    } else {
      flush();
      result.push(part);
    }
  }
  flush();
  return result;
}

/** Walks parts in order, grouping consecutive reasoning/tool/activity blocks into dropdown segments. */
export function segmentExecutionParts(parts: AgentMsgPart[]): ExecutionRenderSegment[] {
  const segments: ExecutionRenderSegment[] = [];
  let activityBuffer: AgentMsgPart[] = [];
  let activityStartIndex = 0;

  const flushActivity = () => {
    if (activityBuffer.length === 0) return;
    if (activityBuffer.length === 1) {
      segments.push({ kind: 'foreground', part: activityBuffer[0]!, index: activityStartIndex });
    } else {
      segments.push({ kind: 'activity', parts: [...activityBuffer], startIndex: activityStartIndex });
    }
    activityBuffer = [];
  };

  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index]!;
    if (
      part.type === 'text' ||
      requiresAttention(part) ||
      isPromotedFileEditPart(part) ||
      isPromotedSecretRequestPart(part) ||
      isPromotedExplorationDossierPart(part) ||
      isPromotedInlineDelegationPart(part) ||
      !isActivityEligible(part)
    ) {
      flushActivity();
      segments.push({ kind: 'foreground', part, index });
      continue;
    }
    if (activityBuffer.length === 0) activityStartIndex = index;
    activityBuffer.push(part);
  }
  flushActivity();
  return segments;
}

/** @deprecated Prefer {@link segmentExecutionParts} for ordered rendering. */
export function partitionExecutionParts(parts: AgentMsgPart[]): { activityParts: AgentMsgPart[]; foregroundParts: AgentMsgPart[] } {
  const activityParts: AgentMsgPart[] = [];
  const foregroundParts: AgentMsgPart[] = [];
  for (const part of parts) {
    if (part.type === 'text' || requiresAttention(part)) foregroundParts.push(part);
    else if (isActivityEligible(part)) activityParts.push(part);
    else foregroundParts.push(part);
  }
  return { activityParts, foregroundParts };
}

export function ExecutionPresentation({
  error,
  parts,
  streaming,
  renderParts,
}: {
  error?: string | null;
  parts: AgentMsgPart[];
  streaming: boolean;
  renderParts: (parts: AgentMsgPart[], streaming: boolean) => ReactNode;
}) {
  return (
    <section aria-label={uiText('components.conversation.content.5f3a7f')} className={styles.section}>
      {error && (
        <Text as="div" role="alert" tone="err" className={styles.error}>
          {error}
        </Text>
      )}
      {renderParts(parts, streaming)}
    </section>
  );
}
