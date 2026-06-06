// @ts-nocheck
import type { CSSProperties } from 'react';
import { useMemo } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Card } from '@/client/lilka/components/molecules/Card';
import { StatusChip, type StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { TaskResponse } from '@/server/lilka/tasks/inbound/dtos/task.dto';

export interface RunsTabProps {
  agent: AgentResponse;
}

const rootStyle: CSSProperties = {
  height: '100%',
  overflow: 'auto',
  padding: 20,
  minWidth: 0,
};

const tableShellStyle: CSSProperties = {
  width: '100%',
  overflowX: 'auto',
};

const cardBodyStyle: CSSProperties = {
  padding: 12,
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
};

const cellStyle: CSSProperties = {
  padding: '10px 14px',
  minWidth: 0,
  overflowWrap: 'anywhere',
};

const runTableResponsiveCss = `
@media (max-width: 560px) {
  .lk-agent-runs-table {
    min-width: 0 !important;
  }

  .lk-agent-runs-table thead {
    display: none;
  }

  .lk-agent-runs-table,
  .lk-agent-runs-table tbody,
  .lk-agent-runs-table tr,
  .lk-agent-runs-table td {
    display: block;
    width: 100%;
  }

  .lk-agent-runs-table tbody {
    display: grid;
    gap: 8px;
    padding: 10px;
  }

  .lk-agent-runs-table tr {
    border: 1px solid var(--lk-divider) !important;
    border-radius: 8px;
    background: var(--lk-panel);
  }

  .lk-agent-runs-table td {
    box-sizing: border-box;
    padding: 7px 10px !important;
  }

  .lk-agent-runs-table td::before {
    content: attr(data-label);
    display: block;
    margin-bottom: 2px;
    color: var(--lk-fg-4);
    font: 700 10px/1.3 var(--lk-ff);
  }
}
`;

function mapTaskStatus(s: TaskResponse['status']): StatusKind {
  if (s === 'pending') return 'queued';
  if (s === 'running') return 'running';
  if (s === 'completed') return 'done';
  return 'error';
}

function toRelative(createdAt: Date | string): string {
  try {
    const d = typeof createdAt === 'string' ? new Date(createdAt) : createdAt;
    const minutes = Math.floor((Date.now() - d.getTime()) / 60_000);
    if (minutes < 1) return 'agora mesmo';
    if (minutes < 60) return `há ${minutes} min`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `há ${hours}h`;
    const days = Math.floor(hours / 24);
    return `há ${days}d`;
  } catch {
    return String(createdAt);
  }
}

function formatTokens(n: number | null | undefined): string {
  if (n == null) return 'Sem dados';
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}

function formatDuration(ms: number | null | undefined): string {
  if (ms == null) return 'Sem dados';
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60_000)}m${Math.floor((ms % 60_000) / 1000)}s`;
}

/**
 * RunsTab — table of recent runs for this agent. Filters tasks by the
 * agent's step ids client-side (server-side filter is a future optimization).
 * Columns show `tokensIn/Out` and `durationMs` populated by the
 * execution pipeline (ExecuteTaskUseCase writes them when the stream emits
 * `finish` with usage).
 */
export function RunsTab({ agent }: RunsTabProps) {
  const tasksQuery = trpc.taskRouter.queryTasks.useQuery();
  const stepsQuery = trpc.stepRouter.querySteps.useQuery();
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();

  const stepIdsForAgent = useMemo(() => {
    const data = stepsQuery.data?.data ?? [];
    return new Set<string>(data.filter((s) => s.agentId === agent.id).map((s) => s.id));
  }, [stepsQuery.data, agent.id]);

  const agencyMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of agenciesQuery.data ?? []) map.set(a.id, a.name);
    return map;
  }, [agenciesQuery.data]);

  const runs = useMemo(() => {
    const tasks = tasksQuery.data ?? [];
    return tasks.filter((t) => (t.agentId && t.agentId === agent.id) || (t.stepId && stepIdsForAgent.has(t.stepId)));
  }, [tasksQuery.data, stepIdsForAgent, agent.id]);

  const isLoadingRuns = tasksQuery.isLoading || stepsQuery.isLoading;
  const blockingError = tasksQuery.isError
    ? 'Não foi possível carregar execuções. Atualize a Console depois de verificar o serviço local de tasks.'
    : stepsQuery.isError
      ? 'Não foi possível carregar os passos do agente. A lista de execuções pode ficar incompleta sem esse vínculo.'
      : null;

  return (
    <div style={rootStyle}>
      <style>{runTableResponsiveCss}</style>
      <Card pad={false}>
        {isLoadingRuns ? (
          <div style={cardBodyStyle}>
            <InlineStatus compact>Carregando execuções deste agente, incluindo tasks vinculadas aos seus passos.</InlineStatus>
          </div>
        ) : blockingError ? (
          <div style={cardBodyStyle}>
            <InlineStatus tone="error" compact>
              {blockingError}
            </InlineStatus>
          </div>
        ) : runs.length === 0 ? (
          <EmptyState
            icon="List"
            title="Sem execuções para este agente"
            description="Quando uma task usar este agente ou um dos passos dele, status, tokens e duração aparecem aqui."
            role="status"
          />
        ) : (
          <div style={cardBodyStyle}>
            {agenciesQuery.isError ? (
              <InlineStatus tone="warning" compact>
                A lista de agências não carregou. As execuções continuam visíveis, mas alguns nomes podem aparecer como não carregados.
              </InlineStatus>
            ) : null}
            <div style={tableShellStyle}>
              <table className="lk-agent-runs-table" style={{ width: '100%', minWidth: 660, borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ background: 'var(--lk-bg-2)', borderBottom: '1px solid var(--lk-border)' }}>
                    {['ID', 'Quando', 'Agência', 'Status', 'Tokens', 'Duração', ''].map((h) => (
                      <th
                        key={h}
                        style={{
                          textAlign: 'left',
                          padding: '10px 14px',
                          fontSize: 10.5,
                          textTransform: 'uppercase',
                          letterSpacing: 0,
                          color: 'var(--lk-fg-3)',
                          fontWeight: 600,
                        }}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {runs.map((r) => {
                    const tokensTotal = (r.tokensIn ?? 0) + (r.tokensOut ?? 0);
                    return (
                      <tr key={r.id} style={{ borderBottom: '1px solid var(--lk-divider)' }}>
                        <td data-label="ID" style={{ ...cellStyle, fontFamily: 'var(--lk-ff-mono)', fontSize: 11.5 }}>
                          {r.id.slice(0, 8)}
                        </td>
                        <td data-label="Quando" style={{ ...cellStyle, color: 'var(--lk-fg-3)' }}>
                          {toRelative(r.createdAt)}
                        </td>
                        <td data-label="Agência" style={cellStyle}>
                          {r.agencyId ? (agencyMap.get(r.agencyId) ?? 'Sem agência carregada') : 'Sem agência'}
                        </td>
                        <td data-label="Status" style={cellStyle}>
                          <StatusChip status={mapTaskStatus(r.status)} />
                        </td>
                        <td data-label="Tokens" style={{ ...cellStyle, fontFamily: 'var(--lk-ff-mono)', color: 'var(--lk-fg-2)' }}>
                          {formatTokens(tokensTotal > 0 ? tokensTotal : null)}
                        </td>
                        <td data-label="Duração" style={{ ...cellStyle, fontFamily: 'var(--lk-ff-mono)', color: 'var(--lk-fg-2)' }}>
                          {formatDuration(r.durationMs)}
                        </td>
                        <td data-label="Ação" style={cellStyle}>
                          <Button
                            variant="ghost"
                            size="sm"
                            iconOnly
                            leftIcon={<Icon name="ChevR" size="sm" />}
                            aria-label={`Abrir execução ${r.id.slice(0, 8)}`}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
