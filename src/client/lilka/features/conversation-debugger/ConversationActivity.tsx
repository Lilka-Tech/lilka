import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { TaskExecutionMessageLike } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { AgentActivityTimeline } from '@/client/lilka/features/task-workflow/components/TaskExecutionHistory/TaskActivityTimeline';
import { trpc } from '@/client/lilka/service';

export interface ConversationActivityProps {
  projectId: string;
  conversationId: string;
  messages?: TaskExecutionMessageLike[];
  compact?: boolean;
  onClose?: () => void;
}

export function messagesForExecution(
  messages: TaskExecutionMessageLike[],
  execution: { createdAt: string | Date; completedAt?: string | Date | null; updatedAt: string | Date },
): TaskExecutionMessageLike[] {
  const start = new Date(execution.createdAt).getTime() - 2_000;
  const end = new Date(execution.completedAt ?? execution.updatedAt).getTime() + 2_000;
  return messages.filter((message) => {
    const occurredAt = new Date(message.createdAt ?? 0).getTime();
    return occurredAt >= start && occurredAt <= end;
  });
}

export function ConversationActivity({ projectId, conversationId, messages = [], compact = false, onClose }: ConversationActivityProps) {
  const [selectedExecutionId, setSelectedExecutionId] = useState<string | null>(null);
  const runsQuery = trpc.executionTraceRouter.listExecutionRuns.useQuery({ projectId, conversationId, limit: 50 }, { refetchInterval: 5_000 });
  const runs = runsQuery.data?.runs ?? [];
  const selectedExecution = runs.find((run) => run.id === selectedExecutionId) ?? runs[0] ?? null;
  const traceQuery = trpc.executionTraceRouter.queryExecutionTrace.useQuery(
    { projectId, traceId: selectedExecution?.id ?? '' },
    { enabled: Boolean(selectedExecution?.id), refetchInterval: selectedExecution?.status === 'running' ? 1_000 : false },
  );

  useEffect(() => {
    if (!selectedExecutionId && runs[0]) setSelectedExecutionId(runs[0].id);
  }, [runs, selectedExecutionId]);

  const executionMessages = useMemo(() => (selectedExecution ? messagesForExecution(messages, selectedExecution) : []), [messages, selectedExecution]);

  return (
    <section style={{ ...rootStyle, ...(compact ? compactRootStyle : {}) }} aria-label="Atividade da conversa">
      <header style={headerStyle}>
        <Icon name="Activity" size="sm" />
        <strong style={{ fontSize: 13 }}>Atividade</strong>
        {runs.length > 0 && (
          <select
            aria-label="Execução exibida"
            value={selectedExecution?.id ?? ''}
            onChange={(event) => setSelectedExecutionId(event.target.value)}
            style={selectStyle}
          >
            {runs.map((run, index) => (
              <option key={run.id} value={run.id}>
                {index === 0 ? 'Execução mais recente' : `Execução ${index + 1}`} · {run.status}
              </option>
            ))}
          </select>
        )}
        <span style={{ flex: 1 }} />
        {onClose && (
          <Button variant="ghost" size="sm" iconOnly aria-label="Fechar atividade" onClick={onClose}>
            <Icon name="X" size="sm" />
          </Button>
        )}
      </header>
      <div style={bodyStyle}>
        {(runsQuery.isLoading || traceQuery.isLoading) && <div style={stateStyle}>Carregando atividade dos agentes…</div>}
        {runsQuery.isError && <div style={errorStyle}>Não foi possível carregar as execuções: {runsQuery.error.message}</div>}
        {traceQuery.isError && <div style={errorStyle}>Não foi possível carregar a atividade: {traceQuery.error.message}</div>}
        {!runsQuery.isLoading && runs.length === 0 && <div style={stateStyle}>Nenhuma atividade detalhada foi registrada nesta conversa.</div>}
        {traceQuery.data && (
          <AgentActivityTimeline
            events={traceQuery.data.events}
            snapshots={traceQuery.data.snapshots}
            messages={executionMessages}
            scopeTitle="Conversa"
            scopeSubtitle="Atividade do agente nesta execução"
          />
        )}
      </div>
    </section>
  );
}

const rootStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  height: '100%',
  overflow: 'hidden',
  border: '1px solid var(--lk-border)',
  borderRadius: 9,
  background: 'var(--lk-bg)',
};
const compactRootStyle: CSSProperties = { maxHeight: '100%' };
const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  minHeight: 42,
  padding: '6px 9px 6px 12px',
  borderBottom: '1px solid var(--lk-border)',
};
const bodyStyle: CSSProperties = { minHeight: 0, overflow: 'auto', padding: 10 };
const selectStyle: CSSProperties = {
  height: 30,
  maxWidth: 220,
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  fontSize: 11.5,
};
const stateStyle: CSSProperties = { padding: 16, color: 'var(--lk-fg-2)', fontSize: 13 };
const errorStyle: CSSProperties = { ...stateStyle, color: 'var(--lk-err)' };
