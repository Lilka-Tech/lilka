import { type CSSProperties, type ReactNode, useMemo } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { AgentMsgPartsList } from '@/client/lilka/components/molecules/AgentMsg';
import type { AgentMsgPart } from '@/client/lilka/components/molecules/AgentMsg/AgentMsg.helpers';
import { resolveAgentMsgParts } from '@/client/lilka/features/chat/components/MessagesList/MessagesList';
import type { StepExecutionRecord, TaskExecutionMessageLike, TaskLike } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { trpc } from '@/client/lilka/service';
import type { ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';

type TraceEvent = {
  id: string;
  sequence: number;
  type: string;
  sourceReference?: string | null;
  stepId?: string | null;
  modelCallId?: string | null;
  toolCallId?: string | null;
  payload?: Record<string, unknown> | null;
  occurredAt: string | Date;
};
type ContextSnapshot = {
  id: string;
  stepId?: string | null;
  modelCallId?: string | null;
  requestPreparedEventId?: string | null;
  transportCaptureLevel?: 'logical_only' | 'normalized_request' | 'exact_transport';
  context: Record<string, unknown>;
  createdAt: string | Date;
};
type ItemKind = 'step' | 'tool' | 'message' | 'model' | 'system' | 'error';
type TimelineItem = {
  id: string;
  occurredAt: Date;
  order: number;
  stepId: string | null;
  attemptHint?: number;
  kind: ItemKind;
  title: string;
  subtitle?: string;
  preview?: string;
  content?: ReactNode;
  defaultOpen?: boolean;
};

const kindTone: Record<ItemKind, string> = {
  step: 'var(--lk-info)',
  tool: 'var(--lk-accent)',
  message: 'var(--lk-ok)',
  model: 'var(--lk-run)',
  system: 'var(--lk-fg-3)',
  error: 'var(--lk-err)',
};

function messageParts(message: TaskExecutionMessageLike): AgentMsgPart[] {
  return (
    resolveAgentMsgParts({
      streamParts: message.streamParts ?? undefined,
      parts: undefined,
      content: message.content,
      role: message.role ?? 'assistant',
      id: message.id ?? 'task-message',
      createdAt: new Date(message.createdAt ?? Date.now()),
    } as ConversationResponse['messages'][number]) ?? []
  );
}

export function mergeNarrativeParts(parts: AgentMsgPart[]): AgentMsgPart[] {
  const merged: AgentMsgPart[] = [];
  for (const part of parts) {
    if (part.type === 'tool-call' || part.type === 'activity') continue;
    const previous = merged.at(-1);
    if (previous && previous.type === part.type && (part.type === 'text' || part.type === 'reasoning')) {
      previous.text = `${previous.text.trimEnd()}\n\n${part.text.trimStart()}`;
    } else merged.push({ ...part });
  }
  return merged;
}

function asText(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return undefined;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function eventLabel(type: string): string {
  return (
    (
      {
        'task.started': 'Task iniciada',
        'task.completed': 'Task concluída',
        'task.terminal': 'Resultado terminal confirmado',
        'step.started': 'Step iniciado',
        'step.completed': 'Step concluído',
        'step.failed': 'Step falhou',
        'model.request': 'Interação enviada ao modelo',
        'model.request.prepared': 'Chamada ao modelo preparada',
        'model.request.sent': 'Chamada enviada ao modelo',
        'model.response': 'Resposta do modelo concluída',
        'model.response.completed': 'Resposta do modelo concluída',
        'model.response.failed': 'Chamada ao modelo falhou',
        'model.failed': 'Chamada ao modelo falhou',
        'model.fallback': 'Provider falhou; fallback acionado',
        'model.stream.idle_timeout': 'Provider ficou sem responder',
        'generation.interrupted': 'Geração interrompida',
        'context.compacted': 'Contexto compactado',
        'context.compaction_failed': 'Compactação do contexto falhou',
        'context.compaction.started': 'Compressão de contexto iniciada',
        'context.compaction.completed': 'Compressão de contexto concluída',
        'context.compaction.failed': 'Compressão de contexto falhou',
        'execution.abandoned': 'Execução anterior substituída',
        'workspace.created': 'Workspace preparado',
      } as Record<string, string>
    )[type] ?? type
  );
}

export function toolEventCorrelationKey(event: Pick<TraceEvent, 'toolCallId' | 'sourceReference' | 'payload'>): string | null {
  const payloadId = event.payload?.toolCallId;
  if (event.toolCallId) return event.toolCallId;
  if (typeof payloadId === 'string' && payloadId) return payloadId;
  return event.sourceReference?.match(/^stream:tool-(?:call|result|error):(.+)$/)?.[1] ?? null;
}

export function resolveEventSnapshot(event: TraceEvent, snapshots: ContextSnapshot[]): ContextSnapshot | undefined {
  const payloadSnapshotId = typeof event.payload?.snapshotId === 'string' ? event.payload.snapshotId : undefined;
  return snapshots.find(
    (snapshot) =>
      snapshot.id === payloadSnapshotId ||
      snapshot.requestPreparedEventId === event.id ||
      (Boolean(event.modelCallId) && snapshot.modelCallId === event.modelCallId),
  );
}

export function mergeTraceDetails(details: Array<{ events?: TraceEvent[]; snapshots?: ContextSnapshot[] } | null | undefined>): {
  events: TraceEvent[];
  snapshots: ContextSnapshot[];
} {
  return {
    events: details
      .flatMap((detail) => detail?.events ?? [])
      .sort((left, right) => new Date(left.occurredAt).getTime() - new Date(right.occurredAt).getTime() || left.sequence - right.sequence),
    snapshots: details.flatMap((detail) => detail?.snapshots ?? []),
  };
}

function buildTimeline(
  events: TraceEvent[],
  snapshots: ContextSnapshot[],
  messages: TaskExecutionMessageLike[],
  originalTaskInput?: string | null,
): TimelineItem[] {
  const results = events.filter((event) => event.type === 'tool.result' || event.type === 'tool.call.completed');
  const resultByKey = new Map(
    results.flatMap((event) => {
      const key = toolEventCorrelationKey(event);
      return key ? [[key, event] as const] : [];
    }),
  );
  const items: TimelineItem[] = [];
  if (originalTaskInput?.trim())
    items.push({
      id: 'mission',
      occurredAt: new Date(0),
      order: 0,
      stepId: null,
      kind: 'step',
      title: 'Missão recebida',
      preview: originalTaskInput.slice(0, 180),
      content: <pre style={payloadStyle}>{originalTaskInput}</pre>,
    });

  for (const event of events) {
    if (results.includes(event) || event.type === 'response.part') continue;
    const payload = event.payload ?? {};
    const payloadStepId = typeof payload.stepId === 'string' ? payload.stepId : null;
    if (event.type === 'tool.call' || event.type === 'tool.call.started') {
      const correlationKey = toolEventCorrelationKey(event);
      const result = correlationKey ? resultByKey.get(correlationKey) : undefined;
      const toolName = typeof payload.toolName === 'string' ? payload.toolName : 'Ferramenta';
      const input = asText(payload.input ?? payload.args) ?? '';
      const output = asText(result?.payload?.output ?? result?.payload?.result);
      items.push({
        id: event.id,
        occurredAt: new Date(event.occurredAt),
        order: event.sequence,
        stepId: event.stepId ?? payloadStepId,
        kind: 'tool',
        title: toolName,
        subtitle: result ? 'concluída' : 'sem resultado registrado',
        preview: input.slice(0, 180),
        content: (
          <AgentMsgPartsList
            compact={false}
            parts={[
              { type: 'tool-call', toolCall: { id: event.toolCallId ?? undefined, name: toolName, input, out: output, status: result ? 'done' : 'running' } },
            ]}
          />
        ),
      });
      continue;
    }
    const snapshot = resolveEventSnapshot(event, snapshots);
    const isError = event.type.includes('failed') || event.type.includes('error');
    const isModel = event.type === 'model.request' || event.type === 'model.request.prepared';
    const isCompactionCompleted = event.type === 'context.compaction.completed' || event.type === 'context.compacted';
    const compactionSummary = typeof payload.summary === 'string' ? payload.summary : undefined;
    const fallbackUsed = payload.fallbackUsed === true;
    items.push({
      id: event.id,
      occurredAt: new Date(event.occurredAt),
      order: event.sequence,
      stepId: event.stepId ?? payloadStepId ?? snapshot?.stepId ?? null,
      kind: isError ? 'error' : isModel ? 'model' : event.type.startsWith('step.') || event.type.startsWith('task.') ? 'step' : 'system',
      title: eventLabel(event.type),
      subtitle: isModel && snapshot?.context.kind === 'context-compaction-request' ? 'Compactação de contexto' : undefined,
      preview: isModel
        ? `System prompt, messages, skills, tools, memória, anexos e configuração enviados${snapshot?.transportCaptureLevel === 'exact_transport' ? ' (transporte exato).' : '.'}`
        : asText(payload.summary ?? payload.error ?? payload.reason),
      content:
        isCompactionCompleted && compactionSummary ? (
          <details>
            <summary style={rawSummaryStyle}>{fallbackUsed ? 'Contexto de fallback usado' : 'Contexto resumido pelo modelo'}</summary>
            <pre style={payloadStyle}>{compactionSummary}</pre>
          </details>
        ) : snapshot ? (
          <pre style={payloadStyle}>{JSON.stringify(snapshot.context, null, 2)}</pre>
        ) : Object.keys(payload).length ? (
          <pre style={payloadStyle}>{JSON.stringify(payload, null, 2)}</pre>
        ) : undefined,
      defaultOpen: isModel,
    });
  }

  const currentAttemptByStep = new Map<string, number>();
  for (const [index, message] of messages.entries()) {
    const parts = mergeNarrativeParts(messageParts(message));
    const body = {
      id: message.id,
      role: message.role,
      stepId: message.stepId,
      content: message.content,
      input: message.input,
      output: message.output,
      streamParts: message.streamParts,
      createdAt: message.createdAt,
    };
    const preview = [message.input, message.output, asText(message.content)]
      .filter((value): value is string => typeof value === 'string' && Boolean(value.trim()))
      .join(' ')
      .slice(0, 180);
    const messageStepId = message.stepId ?? null;
    const currentAttempt = messageStepId ? (currentAttemptByStep.get(messageStepId) ?? 0) : 0;
    const attemptHint = messageStepId && message.role === 'user' ? currentAttempt + 1 : currentAttempt || undefined;
    if (messageStepId && attemptHint) currentAttemptByStep.set(messageStepId, attemptHint);
    items.push({
      id: `message-${message.id ?? index}`,
      occurredAt: new Date(message.createdAt ?? Date.now()),
      order: 100_000 + index,
      stepId: messageStepId,
      attemptHint,
      kind: 'message',
      title: `Message · ${message.role ?? 'unknown'}`,
      preview,
      content: (
        <div style={{ display: 'grid', gap: 10 }}>
          {parts.length > 0 && <AgentMsgPartsList parts={parts} compact={false} />}
          <details>
            <summary style={rawSummaryStyle}>Ver entidade completa</summary>
            <pre style={payloadStyle}>{JSON.stringify(body, null, 2)}</pre>
          </details>
        </div>
      ),
    });
  }
  return items.sort((left, right) => left.occurredAt.getTime() - right.occurredAt.getTime() || left.order - right.order);
}

function timestampOf(value: string | Date | undefined): number | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(value) ? `${value.replace(' ', 'T')}Z` : value;
  const timestamp = Date.parse(normalized);
  return Number.isNaN(timestamp) ? null : timestamp;
}

export function resolveTimelineRecord(
  item: Pick<TimelineItem, 'stepId' | 'attemptHint' | 'occurredAt'>,
  records: StepExecutionRecord[],
): StepExecutionRecord | undefined {
  if (!item.stepId) return undefined;
  const candidates = records.filter((record) => record.stepId === item.stepId);
  if (item.attemptHint) {
    const hinted = candidates.find((record) => record.attempt === item.attemptHint);
    if (hinted) return hinted;
  }
  const occurredAt = item.occurredAt.getTime();
  const withinWindow = [...candidates]
    .sort((left, right) => (timestampOf(right.startedAt) ?? 0) - (timestampOf(left.startedAt) ?? 0))
    .find((record) => {
      const startedAt = timestampOf(record.startedAt);
      const completedAt = timestampOf(record.completedAt);
      return startedAt !== null && occurredAt >= startedAt && (completedAt === null || occurredAt <= completedAt + 1_000);
    });
  if (withinWindow) return withinWindow;
  return (
    [...candidates]
      .filter((record) => {
        const startedAt = timestampOf(record.startedAt);
        return startedAt !== null && startedAt <= occurredAt;
      })
      .sort((left, right) => (timestampOf(right.startedAt) ?? 0) - (timestampOf(left.startedAt) ?? 0))[0] ?? candidates[0]
  );
}

function formatTimestamp(date: Date): string {
  if (date.getTime() === 0) return 'início';
  return Number.isNaN(date.getTime())
    ? 'horário indisponível'
    : date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
}

export function TaskActivityTimeline({
  task,
  records,
  messages,
  originalTaskInput,
}: {
  task: TaskLike;
  records: StepExecutionRecord[];
  messages: TaskExecutionMessageLike[];
  originalTaskInput?: string | null;
}) {
  const projectId = task.projectId as string;
  const runsQuery = trpc.executionTraceRouter.listExecutionRuns.useQuery(
    { projectId, taskId: task.id, limit: 100 },
    {
      enabled: Boolean(projectId && task.id),
      refetchInterval: (query) => (query.state.data?.runs.some((run) => run.status === 'running') ? 1_000 : false),
    },
  );
  const runs = runsQuery.data?.runs ?? [];
  const traceQueries = trpc.useQueries((t) =>
    runs.map((run) =>
      t.executionTraceRouter.queryExecutionTrace({ projectId, traceId: run.id }, { refetchInterval: run.status === 'running' ? 1_000 : false }),
    ),
  );
  const { events, snapshots } = mergeTraceDetails(
    traceQueries.map((query) =>
      query.data
        ? {
            events: query.data.events as TraceEvent[],
            snapshots: query.data.snapshots as ContextSnapshot[],
          }
        : null,
    ),
  );
  const traceError = traceQueries.find((query) => query.isError)?.error;
  if ((runsQuery.isLoading || traceQueries.some((query) => query.isLoading)) && messages.length === 0)
    return <div style={emptyStyle}>Carregando atividade dos agentes…</div>;
  if (runsQuery.isError) return <div style={{ ...emptyStyle, color: 'var(--lk-err)' }}>Não foi possível listar os journals: {runsQuery.error.message}</div>;
  if (traceError) return <div style={{ ...emptyStyle, color: 'var(--lk-err)' }}>Não foi possível carregar o journal: {traceError.message}</div>;
  return <AgentActivityTimeline events={events} snapshots={snapshots} records={records} messages={messages} originalTaskInput={originalTaskInput} />;
}

export function AgentActivityTimeline({
  events,
  snapshots,
  records = [],
  messages = [],
  originalTaskInput,
  scopeTitle = 'Task',
  scopeSubtitle = 'Contexto geral da execução',
  grouped = true,
}: {
  events: TraceEvent[];
  snapshots: ContextSnapshot[];
  records?: StepExecutionRecord[];
  messages?: TaskExecutionMessageLike[];
  originalTaskInput?: string | null;
  scopeTitle?: string;
  scopeSubtitle?: string;
  grouped?: boolean;
}) {
  const items = useMemo(() => buildTimeline(events, snapshots, messages, originalTaskInput), [events, snapshots, messages, originalTaskInput]);
  const groups = useMemo(() => {
    const map = new Map<string, { key: string; title: string; subtitle: string; items: TimelineItem[] }>();
    for (const item of items) {
      const record = resolveTimelineRecord(item, records);
      const recordIndex = record ? records.indexOf(record) : -1;
      const key = record ? `${record.stepId}:attempt:${record.attempt ?? recordIndex}` : (item.stepId ?? 'task');
      const group = map.get(key) ?? {
        key,
        title: record?.stepName ?? (item.stepId ? `Step ${item.stepId.slice(0, 8)}` : scopeTitle),
        subtitle: record?.agentName ? `Agente ${record.agentName}${record.attempt ? ` · tentativa ${record.attempt}` : ''}` : scopeSubtitle,
        items: [],
      };
      group.items.push(item);
      map.set(key, group);
    }
    return [...map.values()];
  }, [items, records, scopeSubtitle, scopeTitle]);

  if (items.length === 0) return <div style={emptyStyle}>Nenhuma atividade detalhada foi registrada.</div>;
  if (!grouped) {
    return (
      <div style={flatTimelineStyle}>
        {items.map((item) => (
          <TimelineRow key={item.id} item={item} />
        ))}
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {groups.map((group) => (
        <details key={group.key} open style={groupStyle}>
          <summary style={groupSummaryStyle}>
            <span style={{ display: 'grid', gap: 2, minWidth: 0 }}>
              <strong style={{ fontSize: 13.5 }}>{group.title}</strong>
              <span style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>
                {group.subtitle} · {group.items.length} ações
              </span>
            </span>
            <Icon name="Chev" size="sm" />
          </summary>
          <div style={groupBodyStyle}>
            {group.items.map((item) => (
              <TimelineRow key={item.id} item={item} />
            ))}
          </div>
        </details>
      ))}
    </div>
  );
}

function TimelineRow({ item }: { item: TimelineItem }) {
  return (
    <details open={item.defaultOpen} style={rowStyle}>
      <summary style={rowSummaryStyle}>
        <span aria-hidden="true" style={{ width: 8, height: 8, marginTop: 5, borderRadius: 999, flexShrink: 0, background: kindTone[item.kind] }} />
        <Icon name={item.kind === 'tool' ? 'Console' : item.kind === 'message' ? 'Chat' : item.kind === 'error' ? 'Activity' : 'Play'} size="sm" />
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 13 }}>{item.title}</strong>
            <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', fontFamily: 'var(--lk-ff-mono)' }}>{formatTimestamp(item.occurredAt)}</span>
          </span>
          {item.preview && <span style={previewStyle}>{item.preview}</span>}
        </span>
        {item.content && <Icon name="Chev" size="sm" />}
      </summary>
      {item.content && <div style={rowBodyStyle}>{item.content}</div>}
    </details>
  );
}

const payloadStyle: CSSProperties = {
  margin: 0,
  padding: 12,
  maxHeight: 520,
  overflow: 'auto',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
  borderRadius: 7,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg-2)',
  fontFamily: 'var(--lk-ff-mono)',
  fontSize: 12,
  lineHeight: 1.55,
};
const rawSummaryStyle: CSSProperties = { cursor: 'pointer', color: 'var(--lk-fg-2)', fontSize: 12, fontWeight: 600 };
const groupStyle: CSSProperties = { border: '1px solid var(--lk-border-strong)', borderRadius: 10, background: 'var(--lk-panel)', overflow: 'hidden' };
const groupSummaryStyle: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: 12,
  padding: '12px 14px',
  cursor: 'pointer',
  listStyle: 'none',
  background: 'var(--lk-bg-2)',
};
const groupBodyStyle: CSSProperties = { display: 'grid', gap: 7, padding: 10, borderTop: '1px solid var(--lk-border)' };
const flatTimelineStyle: CSSProperties = { display: 'grid', gap: 7 };
const rowStyle: CSSProperties = { border: '1px solid var(--lk-border)', borderRadius: 8, background: 'var(--lk-panel)', overflow: 'hidden' };
const rowSummaryStyle: CSSProperties = { display: 'flex', alignItems: 'flex-start', gap: 9, padding: '10px 11px', cursor: 'pointer', listStyle: 'none' };
const previewStyle: CSSProperties = { display: 'block', marginTop: 3, color: 'var(--lk-fg-2)', fontSize: 12, lineHeight: 1.45, overflowWrap: 'anywhere' };
const rowBodyStyle: CSSProperties = { padding: 11, borderTop: '1px solid var(--lk-border)' };
const emptyStyle: CSSProperties = { padding: 16, border: '1px solid var(--lk-border-strong)', borderRadius: 8, color: 'var(--lk-fg-2)', fontSize: 13 };
