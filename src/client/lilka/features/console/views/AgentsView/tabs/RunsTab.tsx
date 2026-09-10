import type { CSSProperties } from 'react';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Card } from '@/client/lilka/components/molecules/Card';
import { StatusChip, type StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { TaskResponse } from '@/server/lilka/tasks/inbound/dtos/task.dto';

export interface RunsTabProps {
  agent: AgentResponse;
  projectId?: string;
}

type ConversationRun = {
  runId: string;
  conversationId: string;
  status: 'pending' | 'running' | 'completed' | 'error' | 'cancelled';
  startedAt: string;
  completedAt?: string;
  error?: string;
  conversationTitle: string | null;
  projectId: string | null;
};

type RunRow =
  | {
      source: 'task';
      id: string;
      createdAt: Date | string;
      status: TaskResponse['status'];
      agencyId: string | null;
      tokensIn?: number | null;
      tokensOut?: number | null;
      durationMs?: number | null;
    }
  | {
      source: 'conversation';
      projectId: string | null;
      id: string;
      conversationId: string;
      createdAt: string;
      status: ConversationRun['status'];
      title: string | null;
      durationMs: number | null;
      error?: string;
    };

const rootStyle: CSSProperties = {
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

function mapRunStatus(s: TaskResponse['status'] | ConversationRun['status']): StatusKind {
  if (s === 'pending') return 'queued';
  if (s === 'running') return 'running';
  if (s === 'completed') return 'done';
  return 'error';
}

function durationBetween(startedAt: string, completedAt?: string): number | null {
  if (!completedAt) return null;
  const duration = new Date(completedAt).getTime() - new Date(startedAt).getTime();
  return Number.isFinite(duration) && duration >= 0 ? duration : null;
}

function toRelative(createdAt: Date | string): string {
  try {
    const d = typeof createdAt === 'string' ? new Date(createdAt) : createdAt;
    const minutes = Math.floor((Date.now() - d.getTime()) / 60_000);
    if (minutes < 1) return uiText('components.just.now.1defc1');
    if (minutes < 60) return uiText('console.min.ago.1cf63b', { value0: minutes });
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return uiText('console.h.ago.ba7af6', { value0: hours });
    const days = Math.floor(hours / 24);
    return uiText('console.d.ago.92cb95', { value0: days });
  } catch {
    return String(createdAt);
  }
}

function formatTokens(n: number | null | undefined): string {
  if (n == null) return uiText('console.no.data.bdf048');
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}

function formatDuration(ms: number | null | undefined): string {
  if (ms == null) return uiText('console.no.data.bdf048');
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
export function RunsTab({ agent, projectId }: RunsTabProps) {
  const tasksQuery = trpc.taskRouter.queryTasks.useQuery(projectId ? { projectId } : undefined);
  const stepsQuery = trpc.stepRouter.querySteps.useQuery();
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();
  const conversationRunsQuery = trpc.messageRouter.queryConversationGenerationRunsByAgent.useQuery({ agentId: agent.id, projectId });

  const stepIdsForAgent = useMemo(() => {
    const data = stepsQuery.data?.data ?? [];
    return new Set<string>(data.filter((s) => s.agentId === agent.id).map((s) => s.id));
  }, [stepsQuery.data, agent.id]);

  const agencyMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of agenciesQuery.data ?? []) map.set(a.id, a.name);
    return map;
  }, [agenciesQuery.data]);

  const taskRuns = useMemo(() => {
    const tasks = tasksQuery.data ?? [];
    return tasks.filter((t) => (t.agentId && t.agentId === agent.id) || (t.stepId && stepIdsForAgent.has(t.stepId)));
  }, [tasksQuery.data, stepIdsForAgent, agent.id]);

  const runs = useMemo<RunRow[]>(() => {
    const conversationRuns = ((conversationRunsQuery.data ?? []) as ConversationRun[]).map((run) => ({
      source: 'conversation' as const,
      projectId: run.projectId,
      id: run.runId,
      conversationId: run.conversationId,
      createdAt: run.startedAt,
      status: run.status,
      title: run.conversationTitle,
      durationMs: durationBetween(run.startedAt, run.completedAt),
      error: run.error,
    }));
    const tasks = taskRuns.map((task) => ({
      source: 'task' as const,
      id: task.id,
      createdAt: task.createdAt,
      status: task.status,
      agencyId: task.agencyId ?? null,
      tokensIn: task.tokensIn,
      tokensOut: task.tokensOut,
      durationMs: task.durationMs,
    }));
    return [...conversationRuns, ...tasks].sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime());
  }, [conversationRunsQuery.data, taskRuns]);

  const isLoadingRuns = tasksQuery.isLoading || stepsQuery.isLoading || conversationRunsQuery.isLoading;
  const blockingError = tasksQuery.isError
    ? uiText('console.could.not.load.runs.check.the.local.task.service.5f9770')
    : stepsQuery.isError
      ? uiText('console.could.not.load.the.agent.s.steps.the.run.960aa6')
      : conversationRunsQuery.isError
        ? uiText('console.could.not.load.this.agent.s.conversation.runs.e41b1c')
        : null;

  return (
    <div style={rootStyle}>
      <style>{runTableResponsiveCss}</style>
      <Card pad={false}>
        {isLoadingRuns ? (
          <div style={cardBodyStyle}>
            <InlineStatus compact>{uiText('console.loading.this.agent.s.runs.including.tasks.linked.to.44741f')}</InlineStatus>
          </div>
        ) : blockingError ? (
          <div style={cardBodyStyle}>
            <InlineStatus tone="error" compact>
              {blockingError}
            </InlineStatus>
            <Button
              variant="default"
              size="sm"
              onClick={() => {
                void tasksQuery.refetch();
                void stepsQuery.refetch();
                void conversationRunsQuery.refetch();
              }}
            >
              {uiText('components.try.again.04fc24')}
            </Button>
          </div>
        ) : runs.length === 0 ? (
          <EmptyState
            icon="List"
            title={uiText('console.no.runs.for.this.agent.5f221e')}
            description={uiText('console.when.this.agent.runs.a.conversation.or.task.its.436d53')}
            role="status"
          />
        ) : (
          <div style={cardBodyStyle}>
            {agenciesQuery.isError ? (
              <InlineStatus tone="warning" compact>
                {uiText('console.the.agency.list.did.not.load.runs.are.still.b9a9bf')}
              </InlineStatus>
            ) : null}
            <div style={tableShellStyle}>
              <table className="lk-agent-runs-table" style={{ width: '100%', minWidth: 660, borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ background: 'var(--lk-bg-2)', borderBottom: '1px solid var(--lk-border)' }}>
                    {[
                      'ID',
                      uiText('components.when.9cd63d'),
                      uiText('components.source.8adfd7'),
                      'Status',
                      uiText('chat.details.6dd94e'),
                      uiText('console.duration.92fabe'),
                    ].map((h) => (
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
                    const tokensTotal = r.source === 'task' ? (r.tokensIn ?? 0) + (r.tokensOut ?? 0) : 0;
                    return (
                      <tr key={r.id} style={{ borderBottom: '1px solid var(--lk-divider)' }}>
                        <td data-label="ID" style={{ ...cellStyle, fontFamily: 'var(--lk-ff-mono)', fontSize: 11.5 }}>
                          {r.id.slice(0, 8)}
                        </td>
                        <td data-label={uiText('components.when.9cd63d')} style={{ ...cellStyle, color: 'var(--lk-fg-3)' }}>
                          {toRelative(r.createdAt)}
                        </td>
                        <td data-label={uiText('components.source.d8ecad')} style={cellStyle}>
                          {r.source === 'conversation'
                            ? uiText('chat.conversation.b70a33')
                            : r.agencyId
                              ? (agencyMap.get(r.agencyId) ?? uiText('console.agency.not.loaded.1a2b1a'))
                              : uiText('components.direct.task.0879e8')}
                        </td>
                        <td data-label="Status" style={cellStyle}>
                          <StatusChip status={mapRunStatus(r.status)} />
                        </td>
                        <td data-label={uiText('common.details')} style={{ ...cellStyle, color: 'var(--lk-fg-2)' }}>
                          {r.source === 'conversation' ? (
                            (projectId ?? r.projectId) ? (
                              <Link to={`/projects/${projectId ?? r.projectId}/work?conversation=${r.conversationId}`}>
                                {r.title ?? r.error ?? uiText('components.untitled.conversation.2c1f01')}
                              </Link>
                            ) : (
                              (r.title ?? r.error ?? uiText('components.untitled.conversation.2c1f01'))
                            )
                          ) : (
                            formatTokens(tokensTotal > 0 ? tokensTotal : null)
                          )}
                        </td>
                        <td data-label={uiText('common.duration')} style={{ ...cellStyle, fontFamily: 'var(--lk-ff-mono)', color: 'var(--lk-fg-2)' }}>
                          {formatDuration(r.durationMs)}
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
