import { createContext, type ReactNode, useContext } from 'react';
import { usePresentationDisclosure } from '@/client/lilka/contexts/ConversationPresentationContext';
import { t as uiText } from '@/client/lilka/i18n';
import { extractStructuredToolErrorMessage } from '@/client/lilka/utils/infer-tool-output-status';
import type { AgentMsgPart } from './AgentMsg.helpers';
import { ExecutionDeliverables } from './ExecutionDeliverables';

export { ToolPresentationSecretsContext } from './tool-presentation-secrets-context';
export const ExecutionDisclosureKeysContext = createContext<ReadonlyMap<AgentMsgPart, string> | undefined>(undefined);
export const ExecutionDisclosureDefaultContext = createContext<boolean | undefined>(undefined);
export const ExecutionDisclosureContext = createContext<string | undefined>(undefined);
export function useExecutionDisclosure(defaultOpen = false) {
  const inheritedDefault = useContext(ExecutionDisclosureDefaultContext);
  return usePresentationDisclosure(useContext(ExecutionDisclosureContext), inheritedDefault ?? defaultOpen);
}
export function partDisclosureId(part: AgentMsgPart, index: number): string {
  return part.type === 'tool-call' ? `tool:${part.toolCall.id ?? index}` : `${part.type}:${index}`;
}
export function requiresAttention(part: AgentMsgPart): boolean {
  if (part.type === 'acp-user-prompt') return !part.resolved && (part.prompt.status === 'pending' || part.prompt.status === 'submitting');
  if (part.type === 'activity') return part.activity.status === 'error';
  if (part.type !== 'tool-call') return false;
  return (
    part.toolCall.awaitingConfirmation ||
    part.toolCall.status === 'error' ||
    part.toolCall.status === 'denied' ||
    Boolean(part.toolCall.errorMessage || extractStructuredToolErrorMessage(part.toolCall.out))
  );
}
export function countExecutionActions(parts: AgentMsgPart[]): number {
  return new Set(parts.flatMap((part, index) => (part.type === 'tool-call' ? [part.toolCall.id ?? `part:${index}`] : []))).size;
}
export function partitionExecutionParts(parts: AgentMsgPart[]): { activityParts: AgentMsgPart[]; foregroundParts: AgentMsgPart[] } {
  const activityParts: AgentMsgPart[] = [];
  const foregroundParts: AgentMsgPart[] = [];
  for (const part of parts) {
    if (part.type === 'text' || requiresAttention(part)) foregroundParts.push(part);
    else activityParts.push(part);
  }
  return { activityParts, foregroundParts };
}

export function ExecutionPresentation({
  executionKey,
  projectId,
  status,
  error,
  parts,
  streaming,
  renderParts,
}: {
  executionKey?: string;
  projectId?: string | null;
  status?: 'pending' | 'running' | 'completed' | 'error' | 'cancelled';
  duration?: string;
  error?: string | null;
  parts: AgentMsgPart[];
  streaming: boolean;
  awaitingUserPrompt: boolean;
  renderParts: (parts: AgentMsgPart[], streaming: boolean) => ReactNode;
}) {
  return (
    <section
      aria-label={uiText('components.conversation.content.5f3a7f')}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--lk-chat-activity-gap, 8px)',
        minWidth: 0,
      }}
    >
      {error && (
        <div role="alert" style={{ color: 'var(--lk-err)', overflowWrap: 'anywhere' }}>
          {error}
        </div>
      )}
      {renderParts(parts, streaming)}
      {!streaming && <ExecutionDeliverables key={executionKey} projectId={projectId} parts={parts} status={status} />}
    </section>
  );
}
