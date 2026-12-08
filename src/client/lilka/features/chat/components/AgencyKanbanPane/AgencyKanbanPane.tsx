import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Dot } from '@/client/lilka/components/atoms/Dot';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { type StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { getAgencyWorkflowMeta } from '@/client/lilka/features/agencies/agencyPresentation';
import { AgencyConfigPanel } from '@/client/lilka/features/chat/components/AgencyConfigDrawer';
import { EditorTab } from '@/client/lilka/features/console/views/AgenciesView/EditorTab';
import {
  latestRecordForStep,
  type StepExecutionRecord,
  type StepExecutionStatus,
  sortStepExecutions,
  type TaskExecutionMessageLike,
  type TaskLike,
  upsertTaskCache,
  type ValidationStatus,
} from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { JsonPanel } from '@/client/lilka/features/console/views/AgenciesView/JsonDrawer';
import { LiveProgress } from '@/client/lilka/features/console/views/AgenciesView/LiveProgress';
import { RunColumn, type StepExecutionCardData } from '@/client/lilka/features/console/views/AgenciesView/RunColumn';
import { VersionsTab } from '@/client/lilka/features/console/views/AgenciesView/VersionsTab';
import { AgencyTaskCreateForm } from '@/client/lilka/features/task-workflow/components/AgencyTaskCreateForm';
import { TaskExecutionHistory } from '@/client/lilka/features/task-workflow/components/TaskExecutionHistory';
import { isCloudExecutionTask } from '@/client/lilka/features/task-workflow/hooks/cloud-task-kanban.helpers';
import { useLiveTaskProgress } from '@/client/lilka/features/task-workflow/hooks/useLiveTaskProgress';
import { useAgencyKanban } from '@/client/lilka/hooks/useAgencyKanban';
import { rovingFocusOnKeyDown } from '@/client/lilka/hooks/useRovingFocus';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import styles from './AgencyKanbanPane.module.css';

/* ------------------------------------------------------------------ */
/*  AgencyPaneTab type + persistence                                   */
/* ------------------------------------------------------------------ */

export type AgencyPaneTab = 'kanban' | 'flow' | 'task' | 'config';

const PANE_TABS: { id: Exclude<AgencyPaneTab, 'task'>; label: string; icon: 'Grid' | 'Split' | 'Settings' }[] = [
  { id: 'kanban', label: 'Kanban', icon: 'Grid' },
  { id: 'flow', label: uiText('components.flowchart.48881b'), icon: 'Split' },
  { id: 'config', label: uiText('chat.settings.cfe85a'), icon: 'Settings' },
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
  const { columns, tasks, steps, running, done, errored, isLoading, refetch, retryTask, cancelTask, isActionPending, currentVersionLabel, agencyName } =
    useAgencyKanban(agencyId, { subscribeToVisibleTasks: true });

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
      setDeleteError(err.message || uiText('chat.could.not.delete.the.agency.181705'));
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
    <div className={styles.root}>
      {/* Header */}
      <div className={styles.header}>
        {isSidebarCollapsed && (
          <Button variant="ghost" size="sm" iconOnly onClick={onExpandSidebar} aria-label={uiText('chat.open.list.6a38b8')}>
            <Icon name="Menu" size="sm" />
          </Button>
        )}
        <Text as="span" size={13} weight={600} tone="default" className={styles.headerTitle}>
          {agencyName || uiText('components.agency.0a20ba')}
        </Text>
        <Text as="span" size={11} tone="muted" className={styles.headerVersion}>
          {currentVersionLabel}
        </Text>
        <Text as="span" tone="muted" className={styles.headerMeta}>
          {getAgencyWorkflowMeta({ steps })}
        </Text>
        <div className={styles.spacer} />
      </div>

      {/* Tab bar */}
      <div
        className={styles.paneTabsBar}
        role="tablist"
        aria-label={uiText('chat.toggle.agency.view.e529d7')}
        onKeyDown={(event) => rovingFocusOnKeyDown(event, { horizontal: true })}
      >
        {PANE_TABS.map((t) => {
          const active = paneTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handlePaneTabChange(t.id)}
              className={styles.paneTabButton}
              data-active={active}
            >
              <Icon name={t.icon} size="sm" />
              {t.label}
            </button>
          );
        })}
        <div className={styles.tabSpacer} />
        <Button
          variant={paneTab === 'task' ? 'primary' : 'default'}
          size="sm"
          leftIcon={<Icon name="Plus" size="sm" />}
          onClick={() => handlePaneTabChange('task')}
          aria-pressed={paneTab === 'task'}
        >
          {uiText('chat.new.task.fb0d90')}
        </Button>
        <Button variant="ghost" size="sm" leftIcon={<Icon name="Trash" size="sm" />} onClick={handleDeleteRequest}>
          {uiText('chat.delete.8e7c13')}
        </Button>
      </div>

      {/* Kanban content */}
      {paneTab === 'kanban' && (
        <>
          {/* Metrics bar */}
          <div className={styles.metricsBar}>
            <Metric label={uiText('chat.running.5e1461')} value={running} dot="run" />
            <Metric label={uiText('chat.completed.aca53c')} value={done} dot="ok" />
            <Metric label={uiText('components.errors.009530')} value={errored} dot="err" />
            <Metric label={uiText('components.steps.b63cd9')} value={steps.length} />
            <div className={styles.spacer} />
          </div>

          {/* Kanban columns */}
          <div className={styles.kanban}>
            {isLoading && steps.length === 0 && (
              <Text as="div" tone="muted" className={styles.kanbanStatus}>
                {uiText('components.loading.bca482')}
              </Text>
            )}
            {!isLoading && steps.length === 0 && (
              <Text as="div" tone="muted" className={styles.kanbanStatus}>
                {uiText('chat.no.steps.defined.for.this.agency.351094')}
              </Text>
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
        <div className={styles.taskPaneBody}>
          <div className={styles.taskFormWrap}>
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
        <div className={styles.paneBody}>
          <AgencySettingsPane agencyId={agencyId} onClose={() => handlePaneTabChange('kanban')} />
        </div>
      )}

      {/* Step execution details drawer */}
      {openContext && (
        <StepExecutionDrawer
          key={openContext.task.id}
          context={openContext}
          relatedTasks={tasks}
          agencyName={agencyName}
          isSaving={updateTaskMutation.isPending}
          onSaveValidation={handleSaveValidation}
          onClose={() => setOpen(null)}
        />
      )}

      {/* Delete confirmation dialog */}
      <ConfirmDialog
        isOpen={pendingDelete}
        title={uiText('chat.delete.agency.c1e414')}
        message={uiText('chat.are.you.sure.you.want.to.delete.this.afe166', { value0: agencyName || uiText('chat.this.agency.a0a984') })}
        confirmLabel={uiText('chat.delete.8e7c13')}
        cancelLabel={uiText('components.cancel.c111e0')}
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
  { id: 'details', label: uiText('chat.details.6dd94e'), icon: 'Settings' },
  { id: 'versions', label: uiText('chat.versions.0529ad'), icon: 'Clock' },
  { id: 'json', label: 'JSON', icon: 'Code' },
];

function AgencySettingsPane({ agencyId, onClose }: { agencyId: string; onClose: () => void }) {
  const [tab, setTab] = useState<AgencySettingsTab>('details');

  return (
    <Stack className={styles.settingsRoot}>
      <div
        className={styles.settingsTabBar}
        role="tablist"
        aria-label={uiText('chat.agency.settings.82fd69')}
        onKeyDown={(event) => rovingFocusOnKeyDown(event, { horizontal: true })}
      >
        {AGENCY_SETTINGS_TABS.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              className={styles.paneTabButton}
              data-active={active}
            >
              <Icon name={item.icon} size="sm" />
              {item.label}
            </button>
          );
        })}
      </div>
      <Stack className={styles.settingsBody} role="tabpanel">
        {tab === 'details' && <AgencyConfigPanel agencyId={agencyId} onClose={onClose} />}
        {tab === 'versions' && <VersionsTab agencyId={agencyId} />}
        {tab === 'json' && <JsonPanel agencyId={agencyId} onClose={onClose} />}
      </Stack>
    </Stack>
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
    <Stack gap={2} className={styles.metric}>
      <Text as="div" tone="muted" className={styles.metricLabel}>
        {label}
      </Text>
      <Inline gap={6} align="center">
        {dot && <Dot status={dot} aria-hidden />}
        <Text
          as="span"
          size={14}
          weight={600}
          style={{
            fontFamily: mono ? 'var(--lk-ff-mono)' : 'inherit',
          }}
        >
          {value}
        </Text>
      </Inline>
    </Stack>
  );
}

/* ------------------------------------------------------------------ */
/*  StepExecutionDrawer                                                */
/* ------------------------------------------------------------------ */

function _mapStepStatus(status: StepExecutionStatus): StatusKind {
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
  relatedTasks: TaskLike[];
  agencyName: string;
  isSaving: boolean;
  onSaveValidation: (card: StepExecutionCardData, task: TaskLike, status: ValidationStatus, feedback: string) => void;
  onClose: () => void;
}

function StepExecutionDrawer({ context, relatedTasks, agencyName, isSaving, onSaveValidation, onClose }: StepExecutionDrawerProps) {
  const isCloudTask = isCloudExecutionTask(context.task);
  const record =
    context.card.attempt != null
      ? context.task.stepExecutions?.find((item) => item.stepId === context.card.stepId && (item.attempt ?? 1) === context.card.attempt)
      : latestRecordForStep(context.task, context.card.stepId);
  const [validationStatus, setValidationStatus] = useState<ValidationStatus>(record?.validation?.status ?? context.card.validationStatus);
  const [feedback, setFeedback] = useState(record?.validation?.feedback ?? '');
  const timelineQuery = trpc.taskRouter.queryTaskExecutionTimeline.useQuery(
    { taskId: context.task.id, presentationOnly: true },
    { enabled: !isCloudTask, gcTime: 0 },
  );
  const { lines: progressLines, timelineTask } = useLiveTaskProgress({
    taskId: context.task.id,
    subscribe: context.task.status === 'running',
    executionVenue: context.task.executionVenue,
  });
  const liveTask = (timelineTask as TaskLike | null) ?? context.task;
  const history = useMemo(() => sortStepExecutions(liveTask.stepExecutions ?? []), [liveTask.stepExecutions]);
  const timelineMessages = ((timelineQuery.data as { messages?: TaskExecutionMessageLike[] } | undefined)?.messages ?? []) as TaskExecutionMessageLike[];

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
    <div className={styles.drawerBackdrop}>
      <button type="button" aria-label={uiText('chat.close.execution.details.896c8e')} onClick={onClose} className={styles.backdropButton} />
      <div className={styles.drawer} role="dialog" aria-modal="true" aria-label={uiText('chat.step.execution.details.627296')}>
        <div className={styles.drawerHeader}>
          <div className={styles.drawerHeaderText}>
            <Text as="div" size={13} weight={600} className={styles.wrapAnywhere}>
              {context.card.taskLabel}
            </Text>
            <Text className={`lk-mono ${styles.wrapAnywhere}`} as="div" size={11} tone="muted">
              {context.card.shortId} {uiText('components.current.step.3fea51')} {context.card.stepName}
            </Text>
          </div>
          <Button variant="ghost" size="sm" iconOnly leftIcon={<Icon name="X" size="sm" />} onClick={onClose} aria-label={uiText('components.close.7b2006')} />
        </div>

        <div className={styles.drawerBody}>
          <Section title="Input">
            <div className={styles.codeBlock}>{context.card.input || uiText('chat.no.input.recorded.for.this.step.d61a5e')}</div>
          </Section>

          <Section title="Output">
            <div className={styles.codeBlock}>{context.card.output || uiText('chat.no.output.recorded.for.this.step.7882f2')}</div>
          </Section>

          <Section title={isCloudTask ? uiText('console.comments.6fe305') : uiText('chat.step.history.54e29f')}>
            <TaskExecutionHistory
              records={history}
              messages={timelineMessages}
              historyError={timelineQuery.error?.message}
              task={liveTask}
              relatedTasks={relatedTasks}
              agencyName={agencyName}
              originalTaskInput={liveTask.input}
              liveExecution={isCloudTask ? undefined : <LiveProgress lines={progressLines} records={history} status={liveTask.status} />}
            />
          </Section>

          {!isCloudTask && (
            <Section title={uiText('chat.validation.a5089c')}>
              <div className={styles.validationGrid}>
                <select
                  className="lk-select lk-control-compact"
                  aria-label={uiText('chat.validation.a5089c')}
                  value={validationStatus}
                  onChange={(event) => setValidationStatus(event.target.value as ValidationStatus)}
                >
                  <option value="pending">{uiText('components.pending.87d9a8')}</option>
                  <option value="approved">{uiText('components.approved.74eebf')}</option>
                  <option value="changes_requested">{uiText('components.request.changes.113f94')}</option>
                </select>
                <textarea
                  value={feedback}
                  onChange={(event) => setFeedback(event.target.value)}
                  aria-label={uiText('chat.feedback.to.improve.this.item.in.a.future.run.252591')}
                  placeholder={uiText('chat.feedback.to.improve.this.item.in.a.future.run.252591')}
                  style={{ ...inputStyle, minHeight: 86, height: 'auto', padding: '8px 10px', resize: 'vertical', lineHeight: 1.45 }}
                />
              </div>
            </Section>
          )}
        </div>

        <Inline padding={12} gap={8} justify="end" wrap align="stretch" className={styles.drawerFooter}>
          <Button
            size="sm"
            leftIcon={<Icon name="Copy" size="sm" />}
            onClick={() => copyText([context.card.input, context.card.output].filter(Boolean).join('\n\n'))}
          >
            {uiText('components.copy.885410')}
          </Button>
          {!isCloudTask && (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Icon name="Check" size="sm" />}
              disabled={isSaving}
              onClick={() => onSaveValidation(context.card, context.task, validationStatus, feedback)}
            >
              {uiText('chat.save.validation.e243ae')}
            </Button>
          )}
        </Inline>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <Text as="div" weight={600} tone="subtle" className={styles.sectionTitle}>
        {title}
      </Text>
      {children}
    </div>
  );
}

function copyText(text: string): void {
  if (!text || typeof navigator === 'undefined' || !navigator.clipboard) return;
  navigator.clipboard.writeText(text).catch(() => {});
}
