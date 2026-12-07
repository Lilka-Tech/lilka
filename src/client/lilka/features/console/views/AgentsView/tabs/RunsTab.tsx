import type { CSSProperties } from 'react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Card } from '@/client/lilka/components/molecules/Card';
import { StatusChip, type StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { GraphExecution } from '@/server/lilka/messages/domain/services/decision-graph-execution-inspection';
import type { TaskResponse } from '@/server/lilka/tasks/inbound/dtos/task.dto';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';

export interface RunsTabProps {
  agent: AgentResponse;
  projectId?: string;
}

type ConversationRun = {
  runId: string;
  conversationId: string;
  status: 'pending' | 'running' | 'waiting_input' | 'completed' | 'error' | 'cancelled';
  startedAt: string;
  completedAt?: string;
  error?: string;
  conversationTitle: string | null;
  projectId: string | null;
  executorKind?: 'closed' | 'generative' | 'external';
  effectivePolicyHash?: string;
  capabilitySetHash?: string;
  checkpointVersion?: number;
  stepCount?: number;
  effectCount?: number;
  waitingInput?: {
    requestId: string;
    version: number;
    schema: Record<string, unknown>;
    fields: string[];
  };
  activity?: Array<{ kind: 'observation' | 'effect'; ref: string }>;
  closedTrace?: Array<{
    sequence: number;
    kind: 'decision' | 'effect' | 'stop';
    questionKind?: 'choice' | 'score' | 'noul';
    confidence?: number;
    probability?: number;
    questionId?: string;
    engine?: { configuredEngineId: string; provider: string; model?: string };
    effectIdentity?: {
      proposalId: string;
      capabilityId: string;
      fingerprint: string;
    };
    threshold?: number;
    probabilityThreshold?: number;
    argumentProvenance?: Record<string, string>;
    fallback?: string;
    durationMs: number;
    outcome: string;
  }>;
  graphExecution?: GraphExecution;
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
      run: ConversationRun;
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
  if (s === 'waiting_input') return 'queued';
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

function RunTable({
  runs,
  agencyMap,
  projectId,
  onConversationChanged,
}: {
  runs: RunRow[];
  agencyMap: Map<string, string>;
  projectId?: string;
  onConversationChanged: () => unknown;
}) {
  const headings = [
    'ID',
    uiText('components.when.9cd63d'),
    uiText('components.source.8adfd7'),
    'Status',
    uiText('chat.details.6dd94e'),
    uiText('console.duration.92fabe'),
  ];
  return (
    <div style={tableShellStyle}>
      <table
        className="lk-agent-runs-table"
        style={{
          width: '100%',
          minWidth: 660,
          borderCollapse: 'collapse',
          fontSize: 12,
        }}
      >
        <thead>
          <tr
            style={{
              background: 'var(--lk-bg-2)',
              borderBottom: '1px solid var(--lk-border)',
            }}
          >
            {headings.map((heading) => (
              <Text
                key={heading}
                as="th" weight={600} tone="muted" style={{
                  textAlign: 'left',
                  padding: '10px 14px',
                  fontSize: 10.5,
                  textTransform: 'uppercase',
                  letterSpacing: 0,
                }}
              >
                {heading}
              </Text>
            ))}
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => (
            <RunTableRow key={run.id} run={run} agencyMap={agencyMap} projectId={projectId} onConversationChanged={onConversationChanged} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RunTableRow({
  run,
  agencyMap,
  projectId,
  onConversationChanged,
}: {
  run: RunRow;
  agencyMap: Map<string, string>;
  projectId?: string;
  onConversationChanged: () => unknown;
}) {
  const tokensTotal = run.source === 'task' ? (run.tokensIn ?? 0) + (run.tokensOut ?? 0) : 0;
  return (
    <tr style={{ borderBottom: '1px solid var(--lk-divider)' }}>
      <td
        data-label="ID"
        style={{
          ...cellStyle,
          fontFamily: 'var(--lk-ff-mono)',
          fontSize: 11.5,
        }}
      >
        {run.id.slice(0, 8)}
      </td>
      <td data-label={uiText('components.when.9cd63d')} style={{ ...cellStyle, color: 'var(--lk-fg-3)' }}>
        {toRelative(run.createdAt)}
      </td>
      <td data-label={uiText('components.source.d8ecad')} style={cellStyle}>
        {runSourceText(run, agencyMap)}
      </td>
      <td data-label="Status" style={cellStyle}>
        <StatusChip status={mapRunStatus(run.status)} />
      </td>
      <td data-label={uiText('common.details')} style={{ ...cellStyle, color: 'var(--lk-fg-2)' }}>
        <RunDetails run={run} projectId={projectId} tokensTotal={tokensTotal} onConversationChanged={onConversationChanged} />
      </td>
      <td
        data-label={uiText('common.duration')}
        style={{
          ...cellStyle,
          fontFamily: 'var(--lk-ff-mono)',
          color: 'var(--lk-fg-2)',
        }}
      >
        {formatDuration(run.durationMs)}
      </td>
    </tr>
  );
}

function runSourceText(run: RunRow, agencyMap: Map<string, string>): string {
  if (run.source === 'conversation') return uiText('chat.conversation.b70a33');
  if (run.agencyId) return agencyMap.get(run.agencyId) ?? uiText('console.agency.not.loaded.1a2b1a');
  return uiText('components.direct.task.0879e8');
}

function RunDetails({
  run,
  projectId,
  tokensTotal,
  onConversationChanged,
}: {
  run: RunRow;
  projectId?: string;
  tokensTotal: number;
  onConversationChanged: () => unknown;
}) {
  if (run.source === 'task') return <>{formatTokens(tokensTotal > 0 ? tokensTotal : null)}</>;
  const linkedProjectId = projectId ?? run.projectId;
  return (
    <ConversationRunDetails
      run={run.run}
      title={run.title ?? run.error ?? uiText('components.untitled.conversation.2c1f01')}
      href={linkedProjectId ? `/projects/${linkedProjectId}/work?conversation=${run.conversationId}` : null}
      onChanged={onConversationChanged}
    />
  );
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
  const conversationRunsQuery = trpc.messageRouter.queryConversationGenerationRunsByAgent.useQuery({
    agentId: agent.id,
    projectId,
  });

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
      run,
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
        <RunsContent
          isLoading={isLoadingRuns}
          error={blockingError}
          agencyWarning={agenciesQuery.isError}
          runs={runs}
          agencyMap={agencyMap}
          projectId={projectId}
          onRetry={() => {
            void tasksQuery.refetch();
            void stepsQuery.refetch();
            void conversationRunsQuery.refetch();
          }}
          onConversationChanged={() => conversationRunsQuery.refetch()}
        />
      </Card>
    </div>
  );
}

function RunsContent({
  isLoading,
  error,
  agencyWarning,
  runs,
  agencyMap,
  projectId,
  onRetry,
  onConversationChanged,
}: {
  isLoading: boolean;
  error: string | null;
  agencyWarning: boolean;
  runs: RunRow[];
  agencyMap: Map<string, string>;
  projectId?: string;
  onRetry: () => void;
  onConversationChanged: () => unknown;
}) {
  if (isLoading)
    return (
      <div style={cardBodyStyle}>
        <InlineStatus compact>{uiText('console.loading.this.agent.s.runs.including.tasks.linked.to.44741f')}</InlineStatus>
      </div>
    );
  if (error)
    return (
      <div style={cardBodyStyle}>
        <InlineStatus tone="error" compact>
          {error}
        </InlineStatus>
        <Button variant="default" size="sm" onClick={onRetry}>
          {uiText('components.try.again.04fc24')}
        </Button>
      </div>
    );
  if (!runs.length)
    return (
      <EmptyState
        icon="List"
        title={uiText('console.no.runs.for.this.agent.5f221e')}
        description={uiText('console.when.this.agent.runs.a.conversation.or.task.its.436d53')}
        role="status"
      />
    );
  return (
    <div style={cardBodyStyle}>
      {agencyWarning ? (
        <InlineStatus tone="warning" compact>
          {uiText('console.the.agency.list.did.not.load.runs.are.still.b9a9bf')}
        </InlineStatus>
      ) : null}
      <RunTable runs={runs} agencyMap={agencyMap} projectId={projectId} onConversationChanged={onConversationChanged} />
    </div>
  );
}

export function ConversationRunDetails({
  run,
  title,
  href,
  onChanged,
}: {
  run: ConversationRun;
  title: string;
  href: string | null;
  onChanged: () => unknown;
}) {
  const resume = trpc.messageRouter.resumeClosedExecution.useMutation({
    onSuccess: () => void onChanged(),
  });
  const cancel = trpc.messageRouter.cancelConversationGeneration.useMutation({
    onSuccess: () => void onChanged(),
  });
  const [values, setValues] = useState<Record<string, unknown>>({});
  const waitingInput = run.waitingInput;
  const closedTrace = [...(run.closedTrace ?? [])].sort((left, right) => left.sequence - right.sequence);
  return (
    <div style={{ minWidth: 0, display: 'grid', gap: 6 }}>
      {href ? <Link to={href}>{title}</Link> : <span>{title}</span>}
      {run.executorKind === 'closed' ? <ClosedRunActivity run={run} closedTrace={closedTrace} /> : null}
      {run.graphExecution ? <GraphRunActivity execution={run.graphExecution} /> : null}
      {run.status === 'waiting_input' && waitingInput ? (
        <ResumeRunForm
          run={run}
          waitingInput={waitingInput}
          values={values}
          setValues={setValues}
          isResuming={resume.isPending}
          isCancelling={cancel.isPending}
          resumeError={resume.error?.message}
          onResume={(expectedVersion, submittedValues) =>
            resume.mutate({
              runId: run.runId,
              expectedVersion,
              values: submittedValues,
            })
          }
          onCancel={() =>
            cancel.mutate({
              runId: run.runId,
              conversationId: run.conversationId,
            })
          }
        />
      ) : null}
    </div>
  );
}

function ClosedRunActivity({ run, closedTrace }: { run: ConversationRun; closedTrace: NonNullable<ConversationRun['closedTrace']> }) {
  return (
    <details>
      <summary>{uiText('operational.closedActivity')}</summary>
      <dl style={{ margin: '6px 0', overflowWrap: 'anywhere' }}>
        <dt>{uiText('operational.policyHash')}</dt>
        <dd>{run.effectivePolicyHash ?? '—'}</dd>
        <dt>{uiText('operational.capabilityHash')}</dt>
        <dd>{run.capabilitySetHash ?? '—'}</dd>
        <dt>{uiText('operational.progress')}</dt>
        <dd>
          {run.stepCount ?? 0} {uiText('operational.steps')} {run.effectCount ?? 0} {uiText('operational.effects')}
        </dd>
      </dl>
      <ActivityList closedTrace={closedTrace} activity={run.activity ?? []} />
    </details>
  );
}

function GraphRunActivity({ execution }: { execution: GraphExecution }) {
  return (
    <details>
      <summary>{uiText('decisionFlow.runSummary', { version: execution.version, revision: execution.revision, engine: execution.engine })}</summary>
      <ol aria-label={uiText('decisionFlow.executedPath')}>
        {execution.path.map((step, index) => (
          <li key={`${index}:${step.nodeId}:${step.kind}`}>
            <strong>
              {index + 1}. {step.nodeId} · {step.kind}
            </strong>
            {step.answer ? ` · answer ${JSON.stringify(step.answer)}` : ''}
            {step.routeId ? ` · route ${step.routeId}` : ''}
            {step.effect ? ` · effect ${step.effect}` : ''}
          </li>
        ))}
      </ol>
    </details>
  );
}

function traceEventText(event: NonNullable<ConversationRun['closedTrace']>[number]): string {
  const parts = [
    event.questionKind,
    event.questionId,
    engineText(event.engine),
    effectIdentityText(event.effectIdentity),
    labelledNumber('authority threshold', event.threshold),
    labelledNumber('completion probability threshold', event.probabilityThreshold),
    labelledNumber('confidence', event.confidence),
    labelledNumber('probability', event.probability),
    provenanceText(event.argumentProvenance),
    event.fallback && `fallback ${event.fallback}`,
    event.outcome,
    formatDuration(event.durationMs),
  ];
  return parts.filter(Boolean).join(' · ');
}

function engineText(engine: NonNullable<ConversationRun['closedTrace']>[number]['engine']): string | undefined {
  return engine && `${engine.provider}/${engine.model ?? engine.configuredEngineId}`;
}

function effectIdentityText(effect: NonNullable<ConversationRun['closedTrace']>[number]['effectIdentity']): string | undefined {
  return effect && `${effect.capabilityId} (${effect.fingerprint})`;
}

function labelledNumber(label: string, value: number | undefined): string | undefined {
  return value == null ? undefined : `${label} ${value}`;
}

function provenanceText(provenance: Record<string, string> | undefined): string | undefined {
  return (
    provenance &&
    `provenance ${Object.entries(provenance)
      .map(([argument, source]) => `${argument}=${source}`)
      .join(', ')}`
  );
}

function ActivityList({
  closedTrace,
  activity,
}: {
  closedTrace: NonNullable<ConversationRun['closedTrace']>;
  activity: NonNullable<ConversationRun['activity']>;
}) {
  if (closedTrace.length)
    return (
      <ol aria-label={uiText('operational.closedTrace')}>
        {closedTrace.map((event) => (
          <li key={event.sequence}>
            <strong>
              {event.sequence}. {event.kind}
            </strong>{' '}
            · {traceEventText(event)}
          </li>
        ))}
      </ol>
    );
  if (activity.length)
    return (
      <ol aria-label={uiText('operational.orderedActivity')}>
        {activity.map((event) => (
          <li key={`${event.kind}:${event.ref}`}>
            <strong>{event.kind}</strong>: {event.ref}
          </li>
        ))}
      </ol>
    );
  return <p>{uiText('operational.noActivity')}</p>;
}

type RunInputDefinition = { type?: string; title?: string; enum?: unknown[] };

function ResumeRunField({
  runId,
  field,
  definition,
  value,
  onChange,
}: {
  runId: string;
  field: string;
  definition: RunInputDefinition;
  value: unknown;
  onChange: (field: string, value: unknown) => void;
}) {
  const id = `${runId}-${field}`;
  const label = definition.title ?? field;
  if (definition.enum?.length)
    return (
      <label htmlFor={id}>
        {label}
        <select id={id} value={String(value ?? '')} onChange={(event) => onChange(field, event.target.value)}>
          <option value="" />
          {definition.enum.map((option) => (
            <option key={String(option)} value={String(option)}>
              {String(option)}
            </option>
          ))}
        </select>
      </label>
    );
  if (definition.type === 'boolean')
    return (
      <label htmlFor={id}>
        <input id={id} type="checkbox" checked={value === true} onChange={(event) => onChange(field, event.target.checked)} />
        {label}
      </label>
    );
  const numeric = definition.type === 'number' || definition.type === 'integer';
  return (
    <label htmlFor={id}>
      {label}
      <input
        id={id}
        type={numeric ? 'number' : 'text'}
        value={String(value ?? '')}
        onInput={(event) => onChange(field, numeric ? event.currentTarget.valueAsNumber : event.currentTarget.value)}
      />
    </label>
  );
}

function ResumeRunForm({
  run,
  waitingInput,
  values,
  setValues,
  isResuming,
  isCancelling,
  resumeError,
  onResume,
  onCancel,
}: {
  run: ConversationRun;
  waitingInput: NonNullable<ConversationRun['waitingInput']>;
  values: Record<string, unknown>;
  setValues: (update: (current: Record<string, unknown>) => Record<string, unknown>) => void;
  isResuming: boolean;
  isCancelling: boolean;
  resumeError?: string;
  onResume: (expectedVersion: number, values: Record<string, unknown>) => void;
  onCancel: () => void;
}) {
  const properties = (waitingInput.schema.properties ?? {}) as Record<string, RunInputDefinition>;
  const updateValue = (field: string, value: unknown) => setValues((current) => ({ ...current, [field]: value }));
  return (
    <form
      aria-label={`Resume run ${run.runId}`}
      onSubmit={(event) => {
        event.preventDefault();
        onResume(waitingInput.version, values);
      }}
      style={{ minWidth: 0, display: 'grid', gap: 6 }}
    >
      {waitingInput.fields.map((field) => (
        <ResumeRunField key={field} runId={run.runId} field={field} definition={properties[field] ?? {}} value={values[field]} onChange={updateValue} />
      ))}
      <Inline wrap gap={6} align="stretch">
        <Button type="submit" size="sm" disabled={isResuming}>
          {isResuming ? 'Resuming…' : 'Resume run'}
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={isCancelling} onClick={onCancel}>
          {uiText('operational.cancelRun')}
        </Button>
      </Inline>
      {resumeError ? (
        <InlineStatus tone="error" compact>
          {resumeError.includes('stale') ? 'This form is stale. Reload the run and try again.' : resumeError}
        </InlineStatus>
      ) : null}
    </form>
  );
}
