import { type CSSProperties, type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { StatusChip, type StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import { AgencyConfigDrawer } from '@/client/lilka/features/chat/components/AgencyConfigDrawer';
import { type AgencyConfigAction, AgencyConfigMenu } from '@/client/lilka/features/chat/components/AgencyConfigMenu';
import { AgencyVersionsDrawer } from '@/client/lilka/features/chat/components/AgencyVersionsDrawer';
import { EditorTab } from '@/client/lilka/features/console/views/AgenciesView/EditorTab';
import {
  latestRecordForStep,
  type StepExecutionRecord,
  type StepExecutionStatus,
  type TaskLike,
  upsertTaskCache,
  type ValidationStatus,
} from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { JsonDrawer } from '@/client/lilka/features/console/views/AgenciesView/JsonDrawer';
import {
  appendLiveProgressLine,
  LiveProgress,
  type LiveProgressLine,
  toLiveProgressLine,
} from '@/client/lilka/features/console/views/AgenciesView/LiveProgress';
import { RunColumn, type StepExecutionCardData } from '@/client/lilka/features/console/views/AgenciesView/RunColumn';
import { useAgencyKanban } from '@/client/lilka/hooks/useAgencyKanban';
import { trpc } from '@/client/lilka/service';

/* ------------------------------------------------------------------ */
/*  Styles                                                             */
/* ------------------------------------------------------------------ */

const rootStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  minWidth: 0,
  position: 'relative',
  background: 'var(--lk-bg)',
};

const headerStyle: CSSProperties = {
  minHeight: 52,
  padding: '8px 20px',
  borderBottom: '1px solid var(--lk-border)',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  boxSizing: 'border-box',
};

const metricsBarStyle: CSSProperties = {
  display: 'flex',
  gap: 14,
  padding: '12px 20px',
  borderBottom: '1px solid var(--lk-border)',
  alignItems: 'center',
};

const kanbanStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  gap: 14,
  padding: 20,
  overflowX: 'auto',
  minHeight: 0,
  background: 'var(--lk-bg)',
};

const drawerBackdropStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  background: 'oklch(0.2 0.01 300 / 0.35)',
  display: 'flex',
  justifyContent: 'flex-end',
  zIndex: 50,
};

const drawerStyle: CSSProperties = {
  width: 560,
  maxWidth: '95vw',
  height: '100%',
  background: 'var(--lk-panel)',
  borderLeft: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  boxShadow: 'var(--lk-sh-pop)',
  position: 'relative',
  zIndex: 1,
};

const backdropButtonStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  border: 0,
  background: 'transparent',
  cursor: 'default',
  padding: 0,
};

const codeBlockStyle: CSSProperties = {
  minHeight: 120,
  maxHeight: 220,
  overflow: 'auto',
  whiteSpace: 'pre-wrap',
  fontFamily: 'var(--lk-ff-mono)',
  fontSize: 11.5,
  lineHeight: 1.55,
  color: 'var(--lk-fg-2)',
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  padding: 10,
};

/* ------------------------------------------------------------------ */
/*  Tab bar styles                                                     */
/* ------------------------------------------------------------------ */

const paneTabsBarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  padding: '8px 18px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  gap: 8,
  minHeight: 52,
  boxSizing: 'border-box',
};

const paneTabBtnBase: CSSProperties = {
  height: 36,
  padding: '0 12px',
  background: 'transparent',
  border: '1px solid transparent',
  borderRadius: 8,
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 6,
  whiteSpace: 'nowrap',
  fontFamily: 'var(--lk-ff)',
};

/* ------------------------------------------------------------------ */
/*  AgencyPaneTab type + persistence                                   */
/* ------------------------------------------------------------------ */

export type AgencyPaneTab = 'kanban' | 'flow';

const PANE_TABS: { id: AgencyPaneTab; label: string }[] = [
  { id: 'kanban', label: 'Kanban' },
  { id: 'flow', label: 'Fluxograma' },
];

function paneTabStorageKey(agencyId: string): string {
  return `lilka:chat:agencyPaneTab:${agencyId}`;
}

export function readStoredPaneTab(agencyId: string): AgencyPaneTab {
  try {
    const raw = sessionStorage.getItem(paneTabStorageKey(agencyId));
    if (raw === 'kanban' || raw === 'flow') return raw;
  } catch {
    /* sessionStorage unavailable */
  }
  return 'kanban';
}

export function writeStoredPaneTab(agencyId: string, tab: AgencyPaneTab): void {
  try {
    sessionStorage.setItem(paneTabStorageKey(agencyId), tab);
  } catch {
    /* sessionStorage unavailable */
  }
}

/* ------------------------------------------------------------------ */
/*  Props                                                              */
/* ------------------------------------------------------------------ */

export interface AgencyKanbanPaneProps {
  agencyId: string;
  isSidebarCollapsed: boolean;
  onExpandSidebar: () => void;
  onAgencyDeleted?: () => void;
}

/* ------------------------------------------------------------------ */
/*  Internal types                                                     */
/* ------------------------------------------------------------------ */

interface OpenExecutionContext {
  taskId: string;
  stepId: string;
}

interface ResolvedExecutionContext {
  card: StepExecutionCardData;
  task: TaskLike;
}

/* ------------------------------------------------------------------ */
/*  Main component                                                     */
/* ------------------------------------------------------------------ */

export function AgencyKanbanPane({ agencyId, isSidebarCollapsed, onExpandSidebar, onAgencyDeleted }: AgencyKanbanPaneProps) {
  const utils = trpc.useUtils();
  const {
    columns,
    tasks,
    steps,
    running,
    done,
    errored,
    isLoading,
    refetch,
    retryTask,
    cancelTask,
    isActionPending,
    currentVersionLabel,
    agencyName,
    agencyEmoji,
  } = useAgencyKanban(agencyId);

  const [open, setOpen] = useState<OpenExecutionContext | null>(null);
  const [newTaskOpen, setNewTaskOpen] = useState(false);
  const [paneTab, setPaneTab] = useState<AgencyPaneTab>(() => readStoredPaneTab(agencyId));

  /* Config menu drawer/dialog state */
  const [configDrawerOpen, setConfigDrawerOpen] = useState(false);
  const [versionsDrawerOpen, setVersionsDrawerOpen] = useState(false);
  const [jsonOpen, setJsonOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  /* Delete mutation */
  const deleteAgencyMutation = trpc.agencyRouter.deleteAgency.useMutation({
    onSuccess: () => {
      setPendingDelete(false);
      setDeleteError(null);
      onAgencyDeleted?.();
    },
    onError: (err) => {
      setDeleteError(err.message || 'Falha ao excluir agência.');
    },
  });

  /* Config menu action handler */
  const handleConfigAction = useCallback((action: AgencyConfigAction) => {
    switch (action) {
      case 'config':
        setConfigDrawerOpen(true);
        break;
      case 'delete':
        setDeleteError(null);
        setPendingDelete(true);
        break;
    }
  }, []);

  const handleConfirmDelete = useCallback(() => {
    deleteAgencyMutation.mutate({ id: agencyId });
  }, [agencyId, deleteAgencyMutation]);

  const handlePaneTabChange = useCallback(
    (tab: AgencyPaneTab) => {
      setPaneTab(tab);
      writeStoredPaneTab(agencyId, tab);
    },
    [agencyId],
  );

  /* Sync paneTab when agencyId changes */
  useEffect(() => {
    setPaneTab(readStoredPaneTab(agencyId));
  }, [agencyId]);

  const updateTaskMutation = trpc.tasksRouter.updateTask.useMutation({
    onSuccess: (task) => {
      if (task) upsertTaskCache(utils, agencyId, task as unknown as TaskLike);
    },
  });

  const openContext = useMemo<ResolvedExecutionContext | null>(() => {
    if (!open) return null;
    const task = tasks.find((item) => item.id === open.taskId);
    if (!task) return null;
    for (const column of columns) {
      const card = column.executions.find((exec) => exec.taskId === open.taskId && exec.stepId === open.stepId);
      if (card) return { task, card };
    }
    return null;
  }, [open, tasks, columns]);

  const handleSaveValidation = (card: StepExecutionCardData, task: TaskLike, status: ValidationStatus, feedback: string) => {
    const existing = [...(task.stepExecutions ?? [])];
    const index = findRecordIndex(existing, card.stepId, card.attempt ?? null);
    const nextRecord: StepExecutionRecord = {
      ...(index >= 0
        ? existing[index]
        : {
            stepId: card.stepId,
            stepName: card.stepName,
            attempt: card.attempt ?? 1,
            agentId: card.agentId,
            agentName: card.agentName,
            agentVersionLabel: card.agentVersionLabel,
            input: card.input ?? '',
            output: card.output,
            status: card.status === 'done' ? 'completed' : card.status === 'error' ? 'failed' : card.status === 'running' ? 'running' : 'skipped',
          }),
      validation: { status, feedback, updatedAt: new Date().toISOString() },
    };
    if (index >= 0) existing[index] = nextRecord;
    else existing.push(nextRecord);
    updateTaskMutation.mutate({ id: task.id, stepExecutions: existing });
  };

  const handleTaskCreated = () => {
    setNewTaskOpen(false);
    refetch();
  };

  return (
    <div style={rootStyle}>
      {/* Header */}
      <div style={headerStyle}>
        {isSidebarCollapsed && (
          <Button variant="ghost" size="sm" iconOnly onClick={onExpandSidebar} aria-label="Abrir lista">
            <Icon name="Menu" size="sm" />
          </Button>
        )}
        {agencyEmoji && <span style={{ fontSize: 18 }}>{agencyEmoji}</span>}
        <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {agencyName || 'Agência'}
        </span>
        <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', fontFamily: 'var(--lk-ff-mono)' }}>{currentVersionLabel}</span>
        <div style={{ flex: 1 }} />
      </div>

      {/* Tab bar */}
      <div style={paneTabsBarStyle} role="tablist" aria-label="Alternar visualização da agência">
        {PANE_TABS.map((t) => {
          const active = paneTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handlePaneTabChange(t.id)}
              style={{
                ...paneTabBtnBase,
                borderColor: active ? 'var(--lk-accent)' : 'var(--lk-border)',
                background: active ? 'var(--lk-accent-soft)' : 'var(--lk-panel)',
                color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
                fontSize: 12.5,
                fontWeight: active ? 600 : 500,
              }}
            >
              {t.label}
            </button>
          );
        })}
        <div style={{ flex: 1 }} />
        <Button size="sm" onClick={() => setVersionsDrawerOpen(true)}>
          Versão
        </Button>
        <AgencyConfigMenu onAction={handleConfigAction} />
        <Button size="sm" onClick={() => setJsonOpen(true)}>
          JSON
        </Button>
      </div>

      {/* Kanban content */}
      {paneTab === 'kanban' && (
        <>
          {/* Metrics bar */}
          <div style={metricsBarStyle}>
            <Metric label="Em execução" value={running} dot="run" />
            <Metric label="Concluídas" value={done} dot="ok" />
            <Metric label="Erros" value={errored} dot="err" />
            <Metric label="Passos" value={steps.length} />
            <div style={{ flex: 1 }} />
            <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={() => setNewTaskOpen(true)}>
              Nova task
            </Button>
          </div>

          {/* Kanban columns */}
          <div style={kanbanStyle}>
            {isLoading && steps.length === 0 && <div style={{ margin: 'auto', color: 'var(--lk-fg-3)', fontSize: 12.5 }}>Carregando…</div>}
            {!isLoading && steps.length === 0 && (
              <div style={{ margin: 'auto', color: 'var(--lk-fg-3)', fontSize: 12.5 }}>Nenhum passo definido para esta agência.</div>
            )}
            {columns.map((column) => (
              <RunColumn
                key={column.stepId}
                data={column}
                onOpenExecution={(card) => {
                  setOpen({ taskId: card.taskId, stepId: card.stepId });
                }}
                onRetry={retryTask}
                onCancel={cancelTask}
                isActionPending={isActionPending}
              />
            ))}
          </div>
        </>
      )}

      {/* Flow editor content */}
      {paneTab === 'flow' && <EditorTab agencyId={agencyId} />}

      {/* Step execution details drawer */}
      {openContext && (
        <StepExecutionDrawer
          key={openContext.task.id}
          context={openContext}
          isSaving={updateTaskMutation.isPending}
          onSaveValidation={handleSaveValidation}
          onClose={() => setOpen(null)}
        />
      )}

      {/* New task drawer */}
      {newTaskOpen && <NewTaskDrawer agencyId={agencyId} onCreated={handleTaskCreated} onClose={() => setNewTaskOpen(false)} />}

      {/* Agency config drawer */}
      {configDrawerOpen && <AgencyConfigDrawer agencyId={agencyId} onClose={() => setConfigDrawerOpen(false)} />}

      {/* Agency versions drawer */}
      {versionsDrawerOpen && <AgencyVersionsDrawer agencyId={agencyId} onClose={() => setVersionsDrawerOpen(false)} />}

      {/* JSON drawer */}
      {jsonOpen && <JsonDrawer agencyId={agencyId} onClose={() => setJsonOpen(false)} />}

      {/* Delete confirmation dialog */}
      <ConfirmDialog
        isOpen={pendingDelete}
        title="Excluir agência"
        message={`Tem certeza que deseja excluir "${agencyName || 'esta agência'}"? Esta ação não pode ser desfeita.`}
        confirmLabel="Excluir"
        cancelLabel="Cancelar"
        variant="danger"
        isPending={deleteAgencyMutation.isPending}
        errorMessage={deleteError}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          setPendingDelete(false);
          setDeleteError(null);
        }}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Metric                                                             */
/* ------------------------------------------------------------------ */

interface MetricProps {
  label: string;
  value: string | number;
  dot?: 'run' | 'ok' | 'err';
  mono?: boolean;
}

function Metric({ label, value, dot, mono }: MetricProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>{label}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        {dot && <span className={`lk-dot lk-${dot}`} />}
        <span
          style={{
            fontSize: 14,
            fontWeight: 600,
            fontFamily: mono ? 'var(--lk-ff-mono)' : 'inherit',
          }}
        >
          {value}
        </span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  NewTaskDrawer                                                      */
/* ------------------------------------------------------------------ */

interface NewTaskDrawerProps {
  agencyId: string;
  onCreated: () => void;
  onClose: () => void;
}

function NewTaskDrawer({ agencyId, onCreated, onClose }: NewTaskDrawerProps) {
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);

  const createTask = trpc.tasksRouter.createTask.useMutation({
    onSuccess: () => onCreated(),
    onError: (err) => setError(err.message ?? 'Erro ao criar task'),
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleSubmit = () => {
    setError(null);
    createTask.mutate({
      type: 'agency',
      agencyId,
      input: input.trim() || undefined,
    });
  };

  return (
    <div style={drawerBackdropStyle}>
      <button type="button" aria-label="Fechar formulário de nova task" onClick={onClose} style={backdropButtonStyle} />
      <div style={{ ...drawerStyle, width: 420 }} role="dialog" aria-modal="true" aria-label="Nova task">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderBottom: '1px solid var(--lk-border)' }}>
          <Icon name="Plus" size="sm" />
          <div style={{ fontWeight: 600, fontSize: 13 }}>Nova task</div>
          <div style={{ flex: 1 }} />
          <Button variant="ghost" size="sm" iconOnly leftIcon={<Icon name="X" size="sm" />} onClick={onClose} aria-label="Fechar" />
        </div>

        <div style={{ flex: 1, padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 10.5, textTransform: 'uppercase', letterSpacing: 0.6, color: 'var(--lk-fg-4)', fontWeight: 600 }}>Input (opcional)</span>
            <textarea
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Descreva o que esta task deve processar…"
              style={{
                ...inputStyle,
                minHeight: 120,
                height: 'auto',
                padding: '10px 12px',
                resize: 'vertical',
                lineHeight: 1.45,
              }}
            />
          </label>
          {error && <div style={{ color: 'var(--lk-err)', fontSize: 12 }}>{error}</div>}
        </div>

        <div style={{ padding: 12, borderTop: '1px solid var(--lk-border)', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <Button size="sm" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" size="sm" leftIcon={<Icon name="Play" size="sm" />} disabled={createTask.isPending} onClick={handleSubmit}>
            {createTask.isPending ? 'Criando…' : 'Criar task'}
          </Button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  StepExecutionDrawer                                                */
/* ------------------------------------------------------------------ */

function mapStepStatus(status: StepExecutionStatus): StatusKind {
  if (status === 'completed') return 'done';
  if (status === 'running') return 'running';
  if (status === 'failed') return 'error';
  return 'skipped';
}

function findRecordIndex(records: StepExecutionRecord[], stepId: string, attempt: number | null): number {
  if (attempt != null) {
    const exact = records.findIndex((record) => record.stepId === stepId && (record.attempt ?? 1) === attempt);
    if (exact >= 0) return exact;
  }
  for (let index = records.length - 1; index >= 0; index -= 1) {
    if (records[index].stepId === stepId) return index;
  }
  return -1;
}

interface StepExecutionDrawerProps {
  context: ResolvedExecutionContext;
  isSaving: boolean;
  onSaveValidation: (card: StepExecutionCardData, task: TaskLike, status: ValidationStatus, feedback: string) => void;
  onClose: () => void;
}

function StepExecutionDrawer({ context, isSaving, onSaveValidation, onClose }: StepExecutionDrawerProps) {
  const record =
    context.card.attempt != null
      ? context.task.stepExecutions?.find((item) => item.stepId === context.card.stepId && (item.attempt ?? 1) === context.card.attempt)
      : latestRecordForStep(context.task, context.card.stepId);
  const history = useMemo(() => sortStepExecutions(context.task.stepExecutions ?? []), [context.task.stepExecutions]);
  const [validationStatus, setValidationStatus] = useState<ValidationStatus>(record?.validation?.status ?? context.card.validationStatus);
  const [feedback, setFeedback] = useState(record?.validation?.feedback ?? '');
  const [progressLines, setProgressLines] = useState<LiveProgressLine[]>([]);

  useEffect(() => {
    setValidationStatus(record?.validation?.status ?? context.card.validationStatus);
    setFeedback(record?.validation?.feedback ?? '');
  }, [record?.validation?.status, record?.validation?.feedback, context.card.validationStatus]);

  trpc.tasksRouter.subscribeToTaskProgress.useSubscription(
    { taskId: context.task.id },
    {
      enabled: context.task.status === 'running',
      onData: (raw: unknown) => {
        const line = toLiveProgressLine(raw);
        if (!line) return;
        setProgressLines((current) => appendLiveProgressLine(current, line));
      },
    },
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div style={drawerBackdropStyle}>
      <button type="button" aria-label="Fechar detalhes da execução" onClick={onClose} style={backdropButtonStyle} />
      <div style={drawerStyle} role="dialog" aria-modal="true" aria-label="Detalhes da execução do passo">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderBottom: '1px solid var(--lk-border)' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: 13 }}>{context.card.taskLabel}</div>
            <div className="lk-mono" style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>
              {context.card.shortId} · passo atual {context.card.stepName} · agência {context.card.agencyVersionLabel ?? 'draft'}
            </div>
          </div>
          <div style={{ flex: 1 }} />
          <Button variant="ghost" size="sm" iconOnly leftIcon={<Icon name="X" size="sm" />} onClick={onClose} aria-label="Fechar" />
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {(context.task.status === 'running' || progressLines.length > 0) && (
            <Section title="Tempo real">
              <LiveProgress lines={progressLines} records={history} />
            </Section>
          )}

          <Section title="Input">
            <div style={codeBlockStyle}>{context.card.input || 'Sem input registrado para este passo.'}</div>
          </Section>

          <Section title="Output">
            <div style={codeBlockStyle}>{context.card.output || 'Sem output registrado para este passo.'}</div>
          </Section>

          <Section title="Histórico de passos">
            <ExecutionHistory records={history} />
          </Section>

          <Section title="Validação">
            <div style={{ display: 'grid', gridTemplateColumns: '160px 1fr', gap: 8 }}>
              <select value={validationStatus} onChange={(event) => setValidationStatus(event.target.value as ValidationStatus)} style={inputStyle}>
                <option value="pending">Pendente</option>
                <option value="approved">Aprovado</option>
                <option value="changes_requested">Pedir ajustes</option>
              </select>
              <textarea
                value={feedback}
                onChange={(event) => setFeedback(event.target.value)}
                placeholder="Feedback para melhorar este item numa próxima execução."
                style={{ ...inputStyle, minHeight: 86, height: 'auto', padding: '8px 10px', resize: 'vertical', lineHeight: 1.45 }}
              />
            </div>
          </Section>
        </div>

        <div style={{ padding: 12, borderTop: '1px solid var(--lk-border)', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <Button
            size="sm"
            leftIcon={<Icon name="Copy" size="sm" />}
            onClick={() => copyText([context.card.input, context.card.output].filter(Boolean).join('\n\n'))}
          >
            Copiar
          </Button>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Icon name="Check" size="sm" />}
            disabled={isSaving}
            onClick={() => onSaveValidation(context.card, context.task, validationStatus, feedback)}
          >
            Salvar validação
          </Button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function sortStepExecutions(records: StepExecutionRecord[]): StepExecutionRecord[] {
  return [...records].sort((a, b) => {
    const aTime = new Date(a.startedAt ?? a.completedAt ?? 0).getTime();
    const bTime = new Date(b.startedAt ?? b.completedAt ?? 0).getTime();
    if (aTime !== bTime) return aTime - bTime;
    return (a.attempt ?? 0) - (b.attempt ?? 0);
  });
}

function formatDateTime(value: string | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function ExecutionHistory({ records }: { records: StepExecutionRecord[] }) {
  if (records.length === 0) {
    return <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>Nenhum passo registrado para esta execução ainda.</div>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {records.map((record, index) => {
        const started = formatDateTime(record.startedAt);
        const completed = formatDateTime(record.completedAt);
        return (
          <div
            key={`${record.stepId}:${record.attempt ?? index}`}
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              padding: 10,
              border: '1px solid var(--lk-border)',
              borderRadius: 8,
              background: 'var(--lk-bg-2)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <StatusChip status={mapStepStatus(record.status)} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{record.stepName}</div>
                <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>
                  {record.agentName ?? 'Sem agente'}
                  {record.attempt ? ` · tentativa ${record.attempt}` : ''}
                  {started ? ` · início ${started}` : ''}
                  {completed ? ` · fim ${completed}` : ''}
                </div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <div style={{ fontSize: 10, color: 'var(--lk-fg-4)', marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0.5 }}>Input</div>
                <div style={{ ...codeBlockStyle, minHeight: 72, maxHeight: 140 }}>{record.input || 'Sem input.'}</div>
              </div>
              <div>
                <div style={{ fontSize: 10, color: 'var(--lk-fg-4)', marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0.5 }}>Output</div>
                <div style={{ ...codeBlockStyle, minHeight: 72, maxHeight: 140 }}>{record.output || 'Sem output.'}</div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <div style={{ fontSize: 10.5, textTransform: 'uppercase', letterSpacing: 0.6, color: 'var(--lk-fg-4)', fontWeight: 600, marginBottom: 6 }}>{title}</div>
      {children}
    </div>
  );
}

function copyText(text: string): void {
  if (!text || typeof navigator === 'undefined' || !navigator.clipboard) return;
  navigator.clipboard.writeText(text).catch(() => {});
}
