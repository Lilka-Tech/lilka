import { type CSSProperties, type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { StatusChip, type StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import { getAgencyWorkflowMeta } from '@/client/lilka/features/agencies/agencyPresentation';
import { AgencyConfigPanel } from '@/client/lilka/features/chat/components/AgencyConfigDrawer';
import { EditorTab } from '@/client/lilka/features/console/views/AgenciesView/EditorTab';
import {
  latestRecordForStep,
  type StepExecutionRecord,
  type StepExecutionStatus,
  type TaskLike,
  upsertTaskCache,
  type ValidationStatus,
} from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { JsonPanel } from '@/client/lilka/features/console/views/AgenciesView/JsonDrawer';
import { LiveProgress } from '@/client/lilka/features/console/views/AgenciesView/LiveProgress';
import { RunColumn, type StepExecutionCardData } from '@/client/lilka/features/console/views/AgenciesView/RunColumn';
import { VersionsTab } from '@/client/lilka/features/console/views/AgenciesView/VersionsTab';
import { AgencyTaskCreateForm } from '@/client/lilka/features/task-workflow/components/AgencyTaskCreateForm';
import { useLiveTaskProgress } from '@/client/lilka/features/task-workflow/hooks/useLiveTaskProgress';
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
  padding: '8px clamp(12px, 4vw, 20px)',
  borderBottom: '1px solid var(--lk-border)',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  boxSizing: 'border-box',
  minWidth: 0,
};

const metricsBarStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: '10px 14px',
  padding: '12px clamp(12px, 4vw, 20px)',
  borderBottom: '1px solid var(--lk-border)',
  alignItems: 'center',
};

const kanbanStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  gap: 14,
  padding: 'clamp(12px, 4vw, 20px)',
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

const paneBodyStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflow: 'auto',
  background: 'var(--lk-bg)',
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
  minWidth: 0,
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
  padding: '0 clamp(10px, 3vw, 18px)',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  gap: 4,
  minHeight: 48,
  minWidth: 0,
  overflowX: 'auto',
  flexWrap: 'wrap',
  boxSizing: 'border-box',
};

const paneTabBtnBase: CSSProperties = {
  height: 38,
  minHeight: 38,
  padding: '0 12px',
  background: 'transparent',
  border: 0,
  borderRadius: 0,
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 6,
  whiteSpace: 'nowrap',
  fontFamily: 'var(--lk-ff)',
  fontSize: 12,
  flexShrink: 0,
};

const settingsTabBarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  padding: '0 16px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  minHeight: 48,
  boxSizing: 'border-box',
  overflowX: 'auto',
  minWidth: 0,
};

const settingsTabButtonStyle: CSSProperties = {
  ...paneTabBtnBase,
};

/* ------------------------------------------------------------------ */
/*  AgencyPaneTab type + persistence                                   */
/* ------------------------------------------------------------------ */

export type AgencyPaneTab = 'kanban' | 'flow' | 'task' | 'config';

const PANE_TABS: { id: Exclude<AgencyPaneTab, 'task'>; label: string; icon: 'Grid' | 'Split' | 'Settings' }[] = [
  { id: 'kanban', label: 'Kanban', icon: 'Grid' },
  { id: 'flow', label: 'Fluxograma', icon: 'Split' },
  { id: 'config', label: 'Configuração', icon: 'Settings' },
];

function paneTabStorageKey(agencyId: string): string {
  return `lilka:chat:agencyPaneTab:${agencyId}`;
}

export function readStoredPaneTab(agencyId: string): AgencyPaneTab {
  try {
    const raw = sessionStorage.getItem(paneTabStorageKey(agencyId));
    if (raw === 'versions' || raw === 'json') return 'config';
    if (raw === 'kanban' || raw === 'flow' || raw === 'task' || raw === 'config') return raw;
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
  } = useAgencyKanban(agencyId, { subscribeToVisibleTasks: true });

  const [open, setOpen] = useState<OpenExecutionContext | null>(null);
  const [paneTab, setPaneTab] = useState<AgencyPaneTab>(() => readStoredPaneTab(agencyId));
  const [pendingDelete, setPendingDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  /* Delete mutation */
  const deleteAgencyMutation = trpc.agencyRouter.deleteAgency.useMutation({
    onSuccess: () => {
      utils.agencyRouter.queryAgencies.invalidate();
      setPendingDelete(false);
      setDeleteError(null);
      onAgencyDeleted?.();
    },
    onError: (err) => {
      setDeleteError(err.message || 'Falha ao excluir agência.');
    },
  });

  const handleDeleteRequest = useCallback(() => {
    setDeleteError(null);
    setPendingDelete(true);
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

  const updateTaskMutation = trpc.taskRouter.updateTask.useMutation({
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
        <span
          style={{
            fontSize: 13,
            fontWeight: 600,
            color: 'var(--lk-fg)',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            minWidth: 0,
            maxWidth: '100%',
          }}
        >
          {agencyName || 'Agência'}
        </span>
        <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', fontFamily: 'var(--lk-ff-mono)', flexShrink: 0 }}>{currentVersionLabel}</span>
        <span style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', flexShrink: 0 }}>{getAgencyWorkflowMeta({ steps })}</span>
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
                borderBottom: active ? '2px solid var(--lk-accent)' : '2px solid transparent',
                color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
                fontWeight: active ? 600 : 500,
              }}
            >
              <Icon name={t.icon} size="sm" />
              {t.label}
            </button>
          );
        })}
        <div style={{ flex: '1 1 20px' }} />
        <Button
          variant={paneTab === 'task' ? 'primary' : 'default'}
          size="sm"
          leftIcon={<Icon name="Plus" size="sm" />}
          onClick={() => handlePaneTabChange('task')}
          aria-pressed={paneTab === 'task'}
        >
          Nova task
        </Button>
        <Button variant="ghost" size="sm" leftIcon={<Icon name="Trash" size="sm" />} onClick={handleDeleteRequest}>
          Excluir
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

      {paneTab === 'task' && (
        <div style={{ ...paneBodyStyle, padding: 'clamp(12px, 4vw, 20px)' }}>
          <div style={{ maxWidth: 760, margin: '0 auto', minWidth: 0 }}>
            <AgencyTaskCreateForm
              agencyId={agencyId}
              onCreated={(task, options) => {
                if (!options?.stayOnForm) {
                  writeStoredPaneTab(agencyId, 'kanban');
                  handlePaneTabChange('kanban');
                  setOpen({ taskId: task.id, stepId: task.stepId ?? steps[0]?.id ?? task.id });
                }
                refetch();
              }}
            />
          </div>
        </div>
      )}

      {paneTab === 'config' && (
        <div style={paneBodyStyle}>
          <AgencySettingsPane agencyId={agencyId} onClose={() => handlePaneTabChange('kanban')} />
        </div>
      )}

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

type AgencySettingsTab = 'details' | 'versions' | 'json';

const AGENCY_SETTINGS_TABS: Array<{ id: AgencySettingsTab; label: string; icon: 'Settings' | 'Clock' | 'Code' }> = [
  { id: 'details', label: 'Detalhes', icon: 'Settings' },
  { id: 'versions', label: 'Versões', icon: 'Clock' },
  { id: 'json', label: 'JSON', icon: 'Code' },
];

function AgencySettingsPane({ agencyId, onClose }: { agencyId: string; onClose: () => void }) {
  const [tab, setTab] = useState<AgencySettingsTab>('details');

  return (
    <div style={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <div style={settingsTabBarStyle} role="tablist" aria-label="Configuração da agência">
        {AGENCY_SETTINGS_TABS.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              style={{
                ...settingsTabButtonStyle,
                borderBottom: active ? '2px solid var(--lk-accent)' : '2px solid transparent',
                color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
                fontWeight: active ? 600 : 500,
              }}
            >
              <Icon name={item.icon} size="sm" />
              {item.label}
            </button>
          );
        })}
      </div>
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }} role="tabpanel">
        {tab === 'details' && <AgencyConfigPanel agencyId={agencyId} onClose={onClose} />}
        {tab === 'versions' && <VersionsTab agencyId={agencyId} />}
        {tab === 'json' && <JsonPanel agencyId={agencyId} onClose={onClose} />}
      </div>
    </div>
  );
}

interface MetricProps {
  label: string;
  value: string | number;
  dot?: 'run' | 'ok' | 'err';
  mono?: boolean;
}

function Metric({ label, value, dot, mono }: MetricProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 54 }}>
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
  const { lines: progressLines, timelineTask } = useLiveTaskProgress({
    taskId: context.task.id,
    subscribe: context.task.status === 'running',
  });
  const liveTask = (timelineTask as TaskLike | null) ?? context.task;

  useEffect(() => {
    setValidationStatus(record?.validation?.status ?? context.card.validationStatus);
    setFeedback(record?.validation?.feedback ?? '');
  }, [record?.validation?.status, record?.validation?.feedback, context.card.validationStatus]);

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
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderBottom: '1px solid var(--lk-border)', minWidth: 0 }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontWeight: 600, fontSize: 13, overflowWrap: 'anywhere' }}>{context.card.taskLabel}</div>
            <div className="lk-mono" style={{ fontSize: 11, color: 'var(--lk-fg-3)', overflowWrap: 'anywhere' }}>
              {context.card.shortId} · passo atual {context.card.stepName} · agência {context.card.agencyVersionLabel ?? 'draft'}
            </div>
          </div>
          <Button variant="ghost" size="sm" iconOnly leftIcon={<Icon name="X" size="sm" />} onClick={onClose} aria-label="Fechar" />
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: 'clamp(12px, 3vw, 16px)', display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
          {(liveTask.status === 'running' || progressLines.length > 0) && (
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
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap: 8, minWidth: 0 }}>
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

        <div style={{ padding: 12, borderTop: '1px solid var(--lk-border)', display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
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
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <StatusChip status={mapStepStatus(record.status)} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{record.stepName}</div>
                <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', overflowWrap: 'anywhere' }}>
                  {record.agentName ?? 'Sem agente'}
                  {record.attempt ? ` · tentativa ${record.attempt}` : ''}
                  {started ? ` · início ${started}` : ''}
                  {completed ? ` · fim ${completed}` : ''}
                </div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 8, minWidth: 0 }}>
              <div>
                <div style={{ fontSize: 10, color: 'var(--lk-fg-4)', marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0 }}>Input</div>
                <div style={{ ...codeBlockStyle, minHeight: 72, maxHeight: 140 }}>{record.input || 'Sem input.'}</div>
              </div>
              <div>
                <div style={{ fontSize: 10, color: 'var(--lk-fg-4)', marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0 }}>Output</div>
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
      <div style={{ fontSize: 10.5, textTransform: 'uppercase', letterSpacing: 0, color: 'var(--lk-fg-4)', fontWeight: 600, marginBottom: 6 }}>{title}</div>
      {children}
    </div>
  );
}

function copyText(text: string): void {
  if (!text || typeof navigator === 'undefined' || !navigator.clipboard) return;
  navigator.clipboard.writeText(text).catch(() => {});
}
