import { type CSSProperties, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';

type DebugTab = 'path' | 'context' | 'messages' | 'tools' | 'compactions' | 'workspace' | 'raw';
type TraceEvent = {
  id: string;
  sequence: number;
  type: string;
  source?: string | null;
  spanId?: string | null;
  parentSpanId?: string | null;
  actorType?: string | null;
  payload?: Record<string, unknown> | null;
  occurredAt: string | Date;
};
type ContextCheckpoint = {
  id: string;
  version: number;
  previousCheckpointId?: string | null;
  reason: string;
  status: 'completed' | 'failed';
  sourceReferences: string[];
  retainedSourceReferences: string[];
  summary?: string | null;
  tokensBefore: number;
  summaryTokens: number;
  retainedTokens: number;
  tokensAfter: number;
  modelMetadata?: Record<string, unknown> | null;
  failure?: Record<string, unknown> | null;
  createdAt: string | Date;
};

const tabs: Array<{ id: DebugTab; label: string }> = [
  { id: 'path', label: 'Caminho' },
  { id: 'context', label: 'Contexto' },
  { id: 'messages', label: 'Mensagens' },
  { id: 'tools', label: 'Ferramentas' },
  { id: 'compactions', label: 'Compactações' },
  { id: 'workspace', label: 'Workspace' },
  { id: 'raw', label: 'Raw' },
];

const pageStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
};

const headerStyle: CSSProperties = {
  minHeight: 52,
  padding: '10px 14px',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-panel)',
};

const monoStyle: CSSProperties = {
  fontFamily: 'var(--lk-ff-mono)',
  fontSize: 11,
  lineHeight: 1.5,
  overflowWrap: 'anywhere',
};

function formatTime(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return 'Horário indisponível';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date);
}

function JsonBlock({ value }: { value: unknown }) {
  return (
    <pre
      style={{
        ...monoStyle,
        margin: 0,
        padding: 12,
        whiteSpace: 'pre-wrap',
        background: 'var(--lk-bg-2)',
        border: '1px solid var(--lk-border)',
        borderRadius: 8,
        overflow: 'auto',
      }}
    >
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

function eventsForTab(tab: DebugTab, events: TraceEvent[]): TraceEvent[] {
  if (tab === 'tools') return events.filter((event) => event.type.startsWith('tool.'));
  if (tab === 'compactions') return events.filter((event) => event.type.startsWith('context.compact'));
  if (tab === 'workspace') return events.filter((event) => event.type.startsWith('workspace.'));
  return events;
}

export function ProjectExecutionDebugPage() {
  const navigate = useNavigate();
  const { projectId = '', traceId = '' } = useParams<{ projectId: string; traceId: string }>();
  const [tab, setTab] = useState<DebugTab>('path');
  const traceQuery = trpc.executionTraceRouter.queryExecutionTrace.useQuery(
    { projectId, traceId },
    { enabled: Boolean(projectId && traceId), refetchInterval: 2_000 },
  );
  const data = traceQuery.data;
  const events = ((data?.events ?? []) as TraceEvent[]).sort((left, right) => left.sequence - right.sequence);
  const visibleEvents = useMemo(() => eventsForTab(tab, events), [events, tab]);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const selectedEvent = visibleEvents.find((event) => event.id === selectedEventId) ?? visibleEvents[visibleEvents.length - 1] ?? null;

  if (traceQuery.isLoading) {
    return (
      <div style={{ ...pageStyle, alignItems: 'center', justifyContent: 'center' }}>
        <InlineStatus icon="Refresh">Carregando trace persistido.</InlineStatus>
      </div>
    );
  }

  if (traceQuery.isError) {
    return (
      <div style={pageStyle}>
        <EmptyState icon="Console" title="Não foi possível carregar o trace" description={traceQuery.error.message} density="fill" tone="error" role="alert" />
      </div>
    );
  }

  if (!data) {
    return (
      <div style={pageStyle}>
        <EmptyState
          icon="Console"
          title="Trace indisponível"
          description="O trace não pertence a este projeto, foi removido ou a task é anterior ao diagnóstico persistente."
          density="fill"
          role="note"
        >
          <Button variant="default" size="sm" onClick={() => navigate(`/projects/${projectId}/agencies`)}>
            Voltar às tasks
          </Button>
        </EmptyState>
      </div>
    );
  }

  const trace = data.trace;
  const snapshots = data.snapshots ?? [];
  const latestSnapshot = snapshots[snapshots.length - 1] ?? null;
  const messages = latestSnapshot?.context && Array.isArray(latestSnapshot.context.messages) ? latestSnapshot.context.messages : [];
  const checkpoints = (data.checkpoints ?? []) as ContextCheckpoint[];

  return (
    <main style={pageStyle} aria-label="Debug da execução">
      <header style={headerStyle}>
        <Button variant="ghost" size="sm" iconOnly aria-label="Voltar às tasks" onClick={() => navigate(`/projects/${projectId}/agencies`)}>
          <Icon name="ChevL" size="sm" />
        </Button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 style={{ margin: 0, fontSize: 14, lineHeight: 1.35 }}>Debug da execução</h1>
          <div style={{ marginTop: 2, color: 'var(--lk-fg-3)', ...monoStyle }}>
            {trace.taskId ? `task ${trace.taskId}` : 'execução sem task'} · trace {trace.id}
          </div>
        </div>
        <span
          style={{
            padding: '2px 7px',
            border: '1px solid var(--lk-border)',
            borderRadius: 999,
            background: trace.status === 'failed' ? 'var(--lk-err-soft)' : trace.status === 'running' ? 'var(--lk-run-soft)' : 'var(--lk-ok-soft)',
            color: trace.status === 'failed' ? 'var(--lk-err)' : trace.status === 'running' ? 'var(--lk-run)' : 'var(--lk-ok)',
            fontSize: 11,
            fontWeight: 700,
          }}
        >
          {trace.status}
        </span>
      </header>

      <nav
        aria-label="Seções do trace"
        style={{ display: 'flex', gap: 2, padding: '6px 10px', overflowX: 'auto', borderBottom: '1px solid var(--lk-border)', background: 'var(--lk-bg-2)' }}
      >
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            aria-pressed={tab === item.id}
            style={{
              height: 28,
              padding: '0 9px',
              border: `1px solid ${tab === item.id ? 'var(--lk-accent)' : 'transparent'}`,
              borderRadius: 6,
              background: tab === item.id ? 'var(--lk-accent-soft)' : 'transparent',
              color: tab === item.id ? 'var(--lk-accent)' : 'var(--lk-fg-2)',
              font: '600 11px var(--lk-ff)',
              cursor: 'pointer',
            }}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {tab === 'context' || tab === 'messages' ? (
        <section style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 12 }}>
          {tab === 'context' && (
            <>
              <div style={{ marginBottom: 8, fontSize: 12, color: 'var(--lk-fg-3)' }}>
                {snapshots.length} snapshot{snapshots.length === 1 ? '' : 's'} imutável(is). Dados sensíveis são removidos antes da persistência.
              </div>
              {latestSnapshot ? <JsonBlock value={latestSnapshot.context} /> : <EmptyLine text="Nenhum contexto foi capturado nesta execução." />}
            </>
          )}
          {tab === 'messages' &&
            (messages.length > 0 ? <JsonBlock value={messages} /> : <EmptyLine text="Nenhuma mensagem foi capturada no snapshot atual." />)}
        </section>
      ) : tab === 'compactions' ? (
        <section style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 12 }}>
          {checkpoints.length === 0 ? (
            <EmptyLine text="Nenhum checkpoint de compactação foi persistido nesta execução." />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {checkpoints.map((checkpoint) => (
                <article
                  key={checkpoint.id}
                  style={{
                    padding: 12,
                    border: '1px solid var(--lk-border)',
                    borderRadius: 8,
                    background: 'var(--lk-bg-2)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <strong style={{ fontSize: 12 }}>Checkpoint v{checkpoint.version}</strong>
                    <span style={{ color: checkpoint.status === 'failed' ? 'var(--lk-err)' : 'var(--lk-ok)', fontSize: 11 }}>{checkpoint.status}</span>
                    <span style={{ marginLeft: 'auto', color: 'var(--lk-fg-3)', fontSize: 10.5 }}>{formatTime(checkpoint.createdAt)}</span>
                  </div>
                  <div style={{ marginTop: 5, color: 'var(--lk-fg-3)', ...monoStyle }}>
                    {checkpoint.reason} · anterior {checkpoint.previousCheckpointId ?? 'raiz'}
                  </div>
                  <div style={{ marginTop: 9, display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6 }}>
                    {[
                      ['Antes', checkpoint.tokensBefore],
                      ['Resumo', checkpoint.summaryTokens],
                      ['Retido', checkpoint.retainedTokens],
                      ['Depois', checkpoint.tokensAfter],
                    ].map(([label, value]) => (
                      <div key={String(label)} style={{ padding: 7, border: '1px solid var(--lk-border)', borderRadius: 6 }}>
                        <div style={{ color: 'var(--lk-fg-3)', fontSize: 10 }}>{label}</div>
                        <div style={{ marginTop: 2, fontWeight: 700, fontSize: 12 }}>{value} tokens</div>
                      </div>
                    ))}
                  </div>
                  <details style={{ marginTop: 10 }}>
                    <summary style={{ cursor: 'pointer', fontSize: 11, color: 'var(--lk-fg-2)' }}>Antes, resumo, retidos e metadados</summary>
                    <div style={{ marginTop: 8 }}>
                      <JsonBlock
                        value={{
                          before: checkpoint.sourceReferences,
                          summary: checkpoint.summary,
                          retained: checkpoint.retainedSourceReferences,
                          effectiveAfter: {
                            summary: checkpoint.summary,
                            retainedReferences: checkpoint.retainedSourceReferences,
                          },
                          model: checkpoint.modelMetadata ?? null,
                          failure: checkpoint.failure ?? null,
                        }}
                      />
                    </div>
                  </details>
                </article>
              ))}
            </div>
          )}
        </section>
      ) : tab === 'raw' ? (
        <section style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 12 }}>
          <JsonBlock value={{ trace, events, snapshots, checkpoints }} />
        </section>
      ) : (
        <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: 'minmax(240px, 34%) minmax(0, 1fr)', overflow: 'hidden' }}>
          <ol style={{ margin: 0, padding: 8, listStyle: 'none', overflowY: 'auto', borderRight: '1px solid var(--lk-border)' }}>
            {visibleEvents.length === 0 && <EmptyLine text={`Nenhum evento em ${tabs.find((item) => item.id === tab)?.label ?? tab}.`} />}
            {visibleEvents.map((event) => (
              <li key={event.id}>
                <button
                  type="button"
                  onClick={() => setSelectedEventId(event.id)}
                  style={{
                    width: '100%',
                    padding: '8px 9px',
                    display: 'grid',
                    gridTemplateColumns: '34px minmax(0, 1fr)',
                    gap: 8,
                    border: `1px solid ${selectedEvent?.id === event.id ? 'var(--lk-accent)' : 'transparent'}`,
                    borderRadius: 8,
                    background: selectedEvent?.id === event.id ? 'var(--lk-accent-soft)' : 'transparent',
                    color: 'inherit',
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <span style={{ ...monoStyle, color: 'var(--lk-fg-4)' }}>#{event.sequence}</span>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: 12, fontWeight: 650, overflowWrap: 'anywhere' }}>{event.type}</span>
                    <span style={{ display: 'block', marginTop: 2, fontSize: 10.5, color: 'var(--lk-fg-3)' }}>{formatTime(event.occurredAt)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <section style={{ minWidth: 0, overflow: 'auto', padding: 12 }} aria-label="Detalhes do evento selecionado">
            {selectedEvent ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700 }}>{selectedEvent.type}</div>
                  <div style={{ marginTop: 3, color: 'var(--lk-fg-3)', ...monoStyle }}>
                    span {selectedEvent.spanId ?? 'sem span'} · parent {selectedEvent.parentSpanId ?? 'raiz'} · source {selectedEvent.source ?? 'runtime'}
                  </div>
                </div>
                <JsonBlock value={selectedEvent.payload ?? {}} />
              </div>
            ) : (
              <EmptyLine text="Selecione um evento para inspecionar payload e causalidade." />
            )}
          </section>
        </div>
      )}
    </main>
  );
}

function EmptyLine({ text }: { text: string }) {
  return <div style={{ padding: 12, color: 'var(--lk-fg-3)', fontSize: 12, lineHeight: 1.5 }}>{text}</div>;
}
