import { createContext, type ReactNode, useContext, useRef, useState } from 'react';
import { useConversationPresentation, usePresentationDisclosure } from '@/client/lilka/contexts/ConversationPresentationContext';
import { extractStructuredToolErrorMessage } from '@/client/lilka/utils/infer-tool-output-status';
import type { AgentMsgPart } from './AgentMsg.helpers';
import { ExecutionDeliverables } from './ExecutionDeliverables';
import { ToolErrorControls } from './ToolErrorControls';

import { ToolPresentationSecretsContext } from './tool-presentation-secrets-context';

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

export function ExecutionPresentation({
  executionKey,
  projectId,
  status,
  duration,
  error,
  parts,
  streaming,
  awaitingUserPrompt,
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
  const root = useRef<HTMLElement>(null);
  const [onlyErrors, setOnlyErrors] = useState(false);
  const preference = useConversationPresentation();
  const [open, setOpen] = usePresentationDisclosure(executionKey ? `${executionKey}:activity` : undefined, preference?.mode === 'detailed');
  const allDetails = parts.filter((part) => part.type !== 'text');
  const failures = allDetails.filter((part) => part.type === 'tool-call' && !part.toolCall.awaitingConfirmation && requiresAttention(part));
  const details = allDetails.filter((part) => !onlyErrors || part.type !== 'tool-call' || (!part.toolCall.awaitingConfirmation && requiresAttention(part)));
  const response = parts.filter((part) => part.type === 'text');
  const attention = details.filter(requiresAttention);
  const actions = countExecutionActions(parts);
  const state = awaitingUserPrompt
    ? 'Ação necessária'
    : status === 'error'
      ? 'Falhou'
      : status === 'cancelled'
        ? 'Interrompido'
        : streaming || status === 'running'
          ? 'Em execução'
          : status === 'pending'
            ? 'Na fila'
            : status === 'completed'
              ? 'Concluído'
              : 'Estado da execução não disponível';
  const expandAll = (expanded: boolean) => {
    setOpen(expanded);
    if (executionKey && preference)
      preference.setExpansions(Object.fromEntries(parts.map((part, index) => [`${executionKey}:${partDisclosureId(part, index)}`, expanded])));
  };
  return (
    <section
      ref={root}
      aria-label="Resumo da execução"
      style={{ display: 'flex', flexDirection: 'column', gap: 'var(--lk-chat-activity-gap, 8px)', minWidth: 0 }}
    >
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, fontSize: 12, color: 'var(--lk-fg-2)' }}>
        <strong title="Tempo entre os eventos registrados pelo backend; não representa fila ou tempo até o primeiro token.">
          {state}
          {duration ? ` · ${duration} registrados` : ''} · {actions} {actions === 1 ? 'ação' : 'ações'}
        </strong>
        {!duration && !streaming && <span>Tempo não disponível</span>}
        <button type="button" className="lk-btn lk-ghost lk-sm" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Recolher atividade' : 'Expandir atividade'}
        </button>
        <button type="button" className="lk-btn lk-ghost lk-sm" onClick={() => expandAll(true)}>
          Expandir tudo
        </button>
        <button type="button" className="lk-btn lk-ghost lk-sm" onClick={() => expandAll(false)}>
          Recolher tudo
        </button>
      </div>
      {actions > 0 && (
        <ToolErrorControls
          root={root}
          count={failures.length}
          onlyErrors={onlyErrors}
          onFilter={(value) => {
            setOnlyErrors(value);
            setOpen(true);
          }}
        />
      )}
      {error && (
        <div role="alert" style={{ color: 'var(--lk-err)', overflowWrap: 'anywhere' }}>
          {error}
        </div>
      )}
      {renderParts(response, streaming)}
      {!streaming && <ExecutionDeliverables key={executionKey} projectId={projectId} parts={parts} status={status} />}
      {!open && attention.length > 0 && renderParts(attention, false)}
      <div role="group" aria-label="Detalhes da execução" hidden={!open} style={{ display: open ? 'grid' : 'none', gap: 8, minWidth: 0 }}>
        {!details.some((part) => part.type === 'reasoning' && part.text.trim()) && (
          <span style={{ fontSize: 12, color: 'var(--lk-fg-2)' }}>Raciocínio não fornecido pelo backend.</span>
        )}
        {renderParts(details, false)}
      </div>
    </section>
  );
}
