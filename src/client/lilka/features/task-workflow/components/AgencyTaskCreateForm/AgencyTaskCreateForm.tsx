import { type ReactNode, type RefObject, useEffect, useId, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { type AttachmentItem, AttachmentPicker } from '@/client/lilka/components/molecules/AttachmentPicker';
import { FileAttachmentChip } from '@/client/lilka/components/molecules/FileAttachmentChip';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { StatusChip } from '@/client/lilka/components/molecules/StatusChip';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { useSubscription } from '@/client/lilka/features/billing/useSubscription';
import { type TaskLike, taskLabel, toShortId, upsertTaskCache } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { useOptionalAgencyKanban } from '@/client/lilka/hooks/AgencyKanbanContext';
import { useAgencyKanban } from '@/client/lilka/hooks/useAgencyKanban';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import styles from './AgencyTaskCreateForm.module.css';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Panel } from '@/client/lilka/components/ui/panel';
import { Text } from '@/client/lilka/components/ui/text';

type StartMode = 'auto' | 'manual' | 'dependency';

async function resolvePlatformAuth(getAccessToken: () => Promise<string | null>) {
  const accessToken = await getAccessToken();
  let tenantId: string | null = null;
  try {
    tenantId = localStorage.getItem('lilka:active-tenant-id');
  } catch {
    tenantId = null;
  }
  if (!accessToken || !tenantId) return undefined;
  return { accessToken, tenantId };
}

export interface AgencyTaskCreateFormProps {
  agencyId: string;
  projectId?: string | null;
  /** Kept temporarily for callers migrating from task-owned worktrees. */
  repositoryPath?: string | null;
  disabled?: boolean;
  compact?: boolean;
  /** Minimal inline UI for agencies monitor pane — hides preview/metrics and collapses advanced options. */
  chatDock?: boolean;
  /** Alias of `chatDock` for project agencies surfaces. */
  inline?: boolean;
  /** Stacked composer used at the bottom of the Broker agency sidebar. */
  sidebarDock?: boolean;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  onLaunchAnimation?: (text: string) => void;
  onCreated?: (task: TaskLike, options?: { stayOnForm?: boolean; openNewConversation?: boolean }) => void;
  onError?: (message: string) => void;
}

export function AgencyTaskCreateForm({ ...props }: AgencyTaskCreateFormProps) {
  const sharedKanban = useOptionalAgencyKanban();
  if (sharedKanban) return <AgencyTaskCreateFormContent {...props} kanban={sharedKanban} />;
  return <StandaloneAgencyTaskCreateForm {...props} />;
}

function StandaloneAgencyTaskCreateForm(props: AgencyTaskCreateFormProps) {
  const kanban = useAgencyKanban(props.agencyId, {
    subscribeToVisibleTasks: false,
  });
  return <AgencyTaskCreateFormContent {...props} kanban={kanban} />;
}

function AgencyTaskCreateFormContent({
  agencyId,
  projectId,
  repositoryPath: _repositoryPath,
  disabled = false,
  compact = false,
  chatDock = false,
  inline = false,
  sidebarDock = false,
  textareaRef,
  onLaunchAnimation,
  onCreated,
  onError,
  kanban,
}: AgencyTaskCreateFormProps & { kanban: ReturnType<typeof useAgencyKanban> }) {
  const isInlineDock = chatDock || inline || sidebarDock;
  const formId = useId();
  const utils = trpc.useUtils();
  const { getAccessToken } = useAuth();
  const subscription = useSubscription();
  const { agencyName, cloudEnabled, currentVersionLabel, tasks, steps, running, done, errored } = kanban;
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [startMode, setStartMode] = useState<StartMode>('manual');
  const [dependsOnTaskId, setDependsOnTaskId] = useState('');
  const [targetStepId, setTargetStepId] = useState('');
  const [startStepId, setStartStepId] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const worktrees = trpc.worktreeRouter.listProjectWorktrees.useQuery(
    { projectId: projectId ?? '00000000-0000-0000-0000-000000000000' },
    { enabled: Boolean(projectId), staleTime: 5_000 },
  ).data;
  const [workspacePaths, setWorkspacePaths] = useState<Record<string, string>>({});
  const [isolatedWorkspace, setIsolatedWorkspace] = useState(false);
  const [workspaceAdvancedOpen, setWorkspaceAdvancedOpen] = useState(false);
  const [taskAdvancedOpen, setTaskAdvancedOpen] = useState(false);

  useEffect(() => {
    if (!worktrees?.repositories.length) return;
    setWorkspacePaths((current) =>
      Object.fromEntries(
        worktrees.repositories.map((repository) => [
          repository.repositoryPath,
          current[repository.repositoryPath] ??
            `__new__:${
              worktrees.selection?.members.find((member) => member.repositoryPath === repository.repositoryPath)?.branch ??
              repository.worktrees.find((entry) => entry.isMain)?.branch ??
              repository.branches[0] ??
              ''
            }`,
        ]),
      ),
    );
  }, [worktrees]);

  const createTask = trpc.taskRouter.createTask.useMutation({
    onSuccess: (task, variables) => {
      if (task) {
        const nextTask = task as unknown as TaskLike;
        upsertTaskCache(utils, agencyId, nextTask);
        onCreated?.(nextTask, {
          stayOnForm: (variables as Record<string, unknown>).stayOnForm as boolean | undefined,
          openNewConversation: (variables as Record<string, unknown>).openNewConversation as boolean | undefined,
        });
      }
      setInput('');
      setAttachments([]);
      setStartMode('manual');
      setDependsOnTaskId('');
      setTargetStepId('');
      setStartStepId('');
      setIsolatedWorkspace(false);
      setWorkspaceAdvancedOpen(false);
      setTaskAdvancedOpen(false);
      setLocalError(null);
    },
    onError: (err) => {
      const message = err.message ?? uiText('task-workflow.failed.to.create.task.5a5fe6');
      setLocalError(message);
      onError?.(message);
    },
  });

  const dependencyOptions = useMemo(() => tasks.slice(0, 20), [tasks]);
  const selectedDependency = dependencyOptions.find((task) => task.id === dependsOnTaskId) ?? null;
  const selectedTargetStep = steps.find((step) => step.id === targetStepId) ?? null;
  const selectedInitialStep = steps.find((step) => step.id === startStepId) ?? null;
  const invalidAggregators = useMemo(
    () => steps.filter((step) => !step.parentId && Boolean(step.subAgencyId || step.parallelChildren?.length) && step.allowedNextStepIds.length !== 1),
    [steps],
  );
  const canCreate = !disabled && !createTask.isPending && (startMode !== 'dependency' || Boolean(dependsOnTaskId));
  const canAutoStart = canCreate && invalidAggregators.length === 0;
  const hasDraft = Boolean(input.trim() || attachments.length > 0 || dependsOnTaskId || targetStepId || startStepId || startMode !== 'manual');
  const controlsDisabled = disabled || createTask.isPending;
  const showLocalOverride = subscription.canRunInCloud && cloudEnabled;
  const inputHelpId = `${formId}-input-help`;
  const errorId = `${formId}-error`;
  const dependencyHelpId = `${formId}-dependency-help`;
  const targetStepHelpId = `${formId}-target-step-help`;
  const initialStepHelpId = `${formId}-initial-step-help`;

  const submit = async (autoStart: boolean, options: { stayOnForm?: boolean; openNewConversation?: boolean; executionVenue?: 'local' | 'cloud' } = {}) => {
    if (!canCreate) return;
    if (autoStart && invalidAggregators.length > 0) {
      setLocalError(
        uiText('task-workflow.fix.the.workflow.before.running.have.exactly.one.a87944', {
          value0: invalidAggregators.map((step) => `"${step.name}"`).join(', '),
        }),
      );
      return;
    }
    setLocalError(null);
    if (isInlineDock && autoStart && onLaunchAnimation) {
      onLaunchAnimation(input);
    }
    const baseBranches = worktrees?.repositories.reduce<Record<string, string>>((result, repository) => {
      const value = workspacePaths[repository.repositoryPath] ?? '';
      if (value.startsWith('__new__:')) result[repository.repositoryPath] = value.slice('__new__:'.length);
      return result;
    }, {});
    const platformAuth = options.executionVenue === 'local' ? undefined : cloudEnabled ? await resolvePlatformAuth(getAccessToken) : undefined;
    createTask.mutate({
      type: TaskType.AGENCY,
      agencyId,
      projectId: projectId || undefined,
      input: input.trim() || undefined,
      attachments: attachments.map((a) => ({
        path: a.path || (a.file as { path?: string } | undefined)?.path || a.name,
        mimeType: a.mimeType,
      })),
      autoStart,
      dependsOnTaskId: startMode === 'dependency' ? dependsOnTaskId : undefined,
      targetStepId: startMode === 'dependency' && targetStepId ? targetStepId : undefined,
      startStepId: startStepId || undefined,
      workspace: projectId ? (isolatedWorkspace ? { mode: 'isolated' as const, baseBranches } : { mode: 'current' as const }) : undefined,
      executionVenue: options.executionVenue,
      platformAuth,
      ...options,
    } as Parameters<typeof createTask.mutate>[0] & {
      stayOnForm?: boolean;
      openNewConversation?: boolean;
    });
  };

  const reset = () => {
    setInput('');
    setAttachments([]);
    setStartMode('manual');
    setDependsOnTaskId('');
    setTargetStepId('');
    setStartStepId('');
    setLocalError(null);
  };

  const isDock = isInlineDock || compact;
  const showHeaderMetrics = !isDock;
  const showPreviewCard = !isDock;

  return (
    <div
      className={styles.shell}
      style={{
        minWidth: 0,
        padding: isInlineDock ? 0 : 14,
        border: isInlineDock ? 'none' : undefined,
        background: isInlineDock ? 'transparent' : undefined,
        boxShadow: isInlineDock ? 'none' : undefined,
        opacity: disabled ? 0.65 : 1,
      }}
      aria-busy={createTask.isPending}
    >
      {!isInlineDock && (
        <Inline gap={8} align="center">
          <div className={styles.headerText}>
            <div className={styles.title}>{agencyName || uiText('components.agency.0a20ba')}</div>
            <div className={styles.subtitle}>
              {uiText('components.workflow.6f4b60')} {currentVersionLabel}
            </div>
          </div>
          {showHeaderMetrics && (
            <>
              <Metric label={uiText('components.runs.f6768d')} value={running} />
              <Metric label={uiText('components.done.431092')} value={done} />
              <Metric label={uiText('connectors.error.8dba36')} value={errored} />
            </>
          )}
        </Inline>
      )}

      <label
        style={{
          display: 'flex',
          flexDirection: isInlineDock && !sidebarDock ? 'row' : 'column',
          gap: sidebarDock ? 8 : isInlineDock ? 10 : 6,
          alignItems: isInlineDock ? 'stretch' : undefined,
        }}
      >
        {!isInlineDock && <span className={styles.labelText}>{uiText('task-workflow.main.input.ae011a')}</span>}
        <textarea
          ref={textareaRef}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder={
            isInlineDock ? uiText('task-workflow.describe.the.task.for.the.agency.977041') : uiText('task-workflow.context.command.or.data.for.the.task.c436de')
          }
          disabled={controlsDisabled}
          aria-describedby={localError ? `${inputHelpId} ${errorId}` : inputHelpId}
          style={{
            ...inputStyle,
            flex: isInlineDock && !sidebarDock ? 1 : undefined,
            height: 'auto',
            minHeight: sidebarDock ? 132 : isInlineDock ? 44 : compact ? 88 : 112,
            padding: '9px 10px',
            lineHeight: 1.45,
            resize: isInlineDock ? 'none' : 'vertical',
          }}
        />
        {isInlineDock && !sidebarDock && (
          <Inline gap={8} align="stretch" wrap className={styles.stretchSelf}>
            {showLocalOverride && (
              <Button
                variant="ghost"
                size="sm"
                disabled={!canAutoStart}
                onClick={() => submit(true, { executionVenue: 'local' })}
                aria-describedby={localError ? errorId : undefined}
                className={styles.runLocalButton}
              >
                {uiText('task-workflow.run.locally.short')}
              </Button>
            )}
            <Button
              variant="primary"
              size="sm"
              disabled={!canAutoStart}
              onClick={() => submit(true)}
              aria-describedby={localError ? errorId : undefined}
              className={styles.runButton}
            >
              <Icon name="Play" size="sm" /> {createTask.isPending ? uiText('components.running.46c6dc') : uiText('task-workflow.run.task.7579ac')}
            </Button>
          </Inline>
        )}
        {!isInlineDock && (
          <span id={inputHelpId} className={styles.helpText}>
            {uiText('task-workflow.can.be.left.empty.the.task.will.start.with.925d29')}
          </span>
        )}
        {!isInlineDock && attachments.length > 0 && (
          <Inline gap={6} align="stretch" wrap className={styles.attachmentsRow}>
            {attachments.map((a) => (
              <FileAttachmentChip
                key={a.id}
                name={a.name}
                extension={a.extension}
                onRemove={() => setAttachments((atts) => atts.filter((x) => x.id !== a.id))}
              />
            ))}
          </Inline>
        )}
        {!isInlineDock && (
          <div className={styles.attachmentPickerRow}>
            <AttachmentPicker filesOnly disabled={controlsDisabled} onAttachmentsSelected={(next) => setAttachments((prev) => [...prev, ...next])} />
          </div>
        )}
      </label>

      {sidebarDock ? (
        <Panel
          as="section"
          aria-label={uiText('task-workflow.configure.execution.and.attachments.a0b790')}
          radius={10}
          tone="solid"
          className={styles.sidebarPanel}
        >
          <Text as="div" size={13} weight={700} tone="default" className={styles.sidebarPanelTitle}>
            <Icon name="Settings" size="sm" /> {uiText('task-workflow.execution.and.attachments.2a72cd')}
          </Text>
          {attachments.length > 0 && (
            <Inline gap={6} align="stretch" wrap>
              {attachments.map((attachment) => (
                <FileAttachmentChip
                  key={attachment.id}
                  name={attachment.name}
                  extension={attachment.extension}
                  onRemove={() => setAttachments((items) => items.filter((item) => item.id !== attachment.id))}
                />
              ))}
            </Inline>
          )}
          <Inline gap={8} align="center" wrap>
            <AttachmentPicker filesOnly disabled={controlsDisabled} onAttachmentsSelected={(next) => setAttachments((current) => [...current, ...next])} />
            {worktrees?.repositories.length ? (
              <button
                type="button"
                role="switch"
                aria-checked={isolatedWorkspace}
                disabled={controlsDisabled}
                onClick={() => setIsolatedWorkspace((value) => !value)}
                className={styles.worktreeSwitch}
                data-checked={isolatedWorkspace}
                data-disabled={controlsDisabled}
              >
                <Icon name="Git" size="sm" className={styles.icon13} />
                <span>{uiText('components.separate.worktree.25fb9a')}</span>
                <span aria-hidden className={styles.switchTrack} data-checked={isolatedWorkspace}>
                  <span className={styles.switchKnob} />
                </span>
              </button>
            ) : null}
            {isolatedWorkspace
              ? worktrees?.repositories.map((repository) => (
                  <label
                    key={repository.repositoryPath}
                    title={repository.repositoryRelativePath}
                    className={styles.branchLabel}
                  >
                    {worktrees.repositories.length > 1 ? (
                      <Text as="span" size={10} tone="muted" className={styles.branchName}>
                        {repository.repositoryRelativePath}
                      </Text>
                    ) : null}
                    <select
                      className={`lk-select lk-control-compact ${styles.branchSelect}`}
                      aria-label={`${uiText('chat.worktreeBaseTitle')} · ${repository.repositoryRelativePath}`}
                      value={(workspacePaths[repository.repositoryPath] ?? '').replace(/^__new__:/, '')}
                      onChange={(event) => setWorkspacePaths((current) => ({ ...current, [repository.repositoryPath]: `__new__:${event.target.value}` }))}
                    >
                      {repository.branches.map((branch) => (
                        <option key={branch} value={branch}>
                          {branch}
                        </option>
                      ))}
                    </select>
                  </label>
                ))
              : null}
          </Inline>
          <div className={styles.advancedSection}>
            <button
              type="button"
              aria-expanded={taskAdvancedOpen}
              onClick={() => setTaskAdvancedOpen((value) => !value)}
              className={styles.advancedToggle}
            >
              <Icon
                name="Chev"
                size="sm"
                className={styles.advancedChevron}
                style={{ transform: taskAdvancedOpen ? 'rotate(0deg)' : 'rotate(-90deg)' }}
              />
              <span>{uiText('task-workflow.advanced.options.short')}</span>
            </button>
            {taskAdvancedOpen ? (
              <div className={styles.advancedBody}>
                <AdvancedTaskOptions
                  formId={formId}
                  startMode={startMode}
                  setStartMode={setStartMode}
                  dependsOnTaskId={dependsOnTaskId}
                  setDependsOnTaskId={setDependsOnTaskId}
                  targetStepId={targetStepId}
                  setTargetStepId={setTargetStepId}
                  startStepId={startStepId}
                  setStartStepId={setStartStepId}
                  controlsDisabled={controlsDisabled}
                  dependencyOptions={dependencyOptions}
                  steps={steps}
                  agencyName={agencyName || uiText('components.agency.0a20ba')}
                  dependencyHelpId={dependencyHelpId}
                  targetStepHelpId={targetStepHelpId}
                  initialStepHelpId={initialStepHelpId}
                  compact
                />
              </div>
            ) : null}
          </div>
        </Panel>
      ) : isInlineDock ? (
        <details className={styles.dockDetails}>
          <summary className={styles.dockSummary}>
            {uiText('task-workflow.configure.execution.and.attachments.a0b790')}
          </summary>
          <div className={styles.dockBody}>
            {attachments.length > 0 && (
              <Inline gap={6} align="stretch" wrap>
                {attachments.map((a) => (
                  <FileAttachmentChip
                    key={a.id}
                    name={a.name}
                    extension={a.extension}
                    onRemove={() => setAttachments((atts) => atts.filter((x) => x.id !== a.id))}
                  />
                ))}
              </Inline>
            )}
            <AttachmentPicker filesOnly disabled={controlsDisabled} onAttachmentsSelected={(next) => setAttachments((prev) => [...prev, ...next])} />
            <AdvancedTaskOptions
              formId={formId}
              startMode={startMode}
              setStartMode={setStartMode}
              dependsOnTaskId={dependsOnTaskId}
              setDependsOnTaskId={setDependsOnTaskId}
              targetStepId={targetStepId}
              setTargetStepId={setTargetStepId}
              startStepId={startStepId}
              setStartStepId={setStartStepId}
              controlsDisabled={controlsDisabled}
              dependencyOptions={dependencyOptions}
              steps={steps}
              agencyName={agencyName || uiText('components.agency.0a20ba')}
              dependencyHelpId={dependencyHelpId}
              targetStepHelpId={targetStepHelpId}
              initialStepHelpId={initialStepHelpId}
            />
          </div>
        </details>
      ) : (
        <AdvancedTaskOptions
          formId={formId}
          startMode={startMode}
          setStartMode={setStartMode}
          dependsOnTaskId={dependsOnTaskId}
          setDependsOnTaskId={setDependsOnTaskId}
          targetStepId={targetStepId}
          setTargetStepId={setTargetStepId}
          startStepId={startStepId}
          setStartStepId={setStartStepId}
          controlsDisabled={controlsDisabled}
          dependencyOptions={dependencyOptions}
          steps={steps}
          agencyName={agencyName || uiText('components.agency.0a20ba')}
          dependencyHelpId={dependencyHelpId}
          targetStepHelpId={targetStepHelpId}
          initialStepHelpId={initialStepHelpId}
        />
      )}

      {!sidebarDock && worktrees?.repositories.length ? (
        <div className={styles.worktreeCard} data-checked={isolatedWorkspace}>
          <button
            type="button"
            role="switch"
            aria-checked={isolatedWorkspace}
            disabled={controlsDisabled}
            onClick={() => setIsolatedWorkspace((value) => !value)}
            className={styles.worktreeToggle}
            data-disabled={controlsDisabled}
          >
            <Icon name="Git" size="sm" className={styles.worktreeIcon} data-checked={isolatedWorkspace} />
            <span className={styles.worktreeLabel}>
              <strong className={styles.worktreeLabelTitle}>{uiText('components.separate.worktree.25fb9a')}</strong>
              <span className={styles.worktreeLabelHint}>
                {isolatedWorkspace
                  ? uiText('task-workflow.creates.isolated.worktree.short')
                  : uiText('task-workflow.uses.the.project.s.current.workspace.b4f684')}
              </span>
            </span>
            <span aria-hidden className={styles.worktreeTrack} data-checked={isolatedWorkspace}>
              <span className={styles.worktreeKnob} />
            </span>
          </button>
          {isolatedWorkspace ? (
            <>
              <Button type="button" variant="ghost" size="sm" onClick={() => setWorkspaceAdvancedOpen((value) => !value)}>
                {workspaceAdvancedOpen ? uiText('task-workflow.hide.bases.e18a86') : uiText('task-workflow.advanced.edit.bases.53a3c8')}
              </Button>
              {workspaceAdvancedOpen
                ? worktrees.repositories.map((repository) => (
                    <Text
                      as="label"
                      key={repository.repositoryPath}
                      size={11}
                      className={styles.workspaceRow}
                    >
                      <span>{repository.repositoryRelativePath}</span>
                      <select
                        className="lk-select lk-control-compact"
                        value={(workspacePaths[repository.repositoryPath] ?? '').replace(/^__new__:/, '')}
                        onChange={(event) => setWorkspacePaths((current) => ({ ...current, [repository.repositoryPath]: `__new__:${event.target.value}` }))}
                      >
                        {repository.branches.map((branch) => (
                          <option key={branch} value={branch}>
                            {branch}
                          </option>
                        ))}
                      </select>
                    </Text>
                  ))
                : null}
            </>
          ) : null}
        </div>
      ) : null}

      {sidebarDock && (
        <Stack gap={8}>
          {showLocalOverride && (
            <Button
              variant="ghost"
              size="sm"
              disabled={!canAutoStart}
              onClick={() => submit(true, { executionVenue: 'local' })}
              aria-describedby={localError ? errorId : undefined}
              className={styles.sidebarAction}
            >
              {uiText('task-workflow.run.locally.short')}
            </Button>
          )}
          <div className={styles.sidebarActionGrid}>
            <Button
              variant="primary"
              size="sm"
              disabled={!canAutoStart}
              onClick={() => submit(true)}
              aria-describedby={localError ? errorId : undefined}
              className={styles.centerButton}
            >
              <Icon name="Play" size="sm" /> {createTask.isPending ? uiText('components.running.46c6dc') : uiText('task-workflow.run.short')}
            </Button>
            <Button
              variant="default"
              size="sm"
              disabled={!canAutoStart}
              onClick={() => submit(true, { stayOnForm: true })}
              aria-describedby={localError ? errorId : undefined}
              className={styles.centerButton}
            >
              <Icon name="Plus" size="sm" /> {uiText('task-workflow.run.and.add.short')}
            </Button>
          </div>
        </Stack>
      )}

      {showPreviewCard && (
        <div className={styles.previewCard}>
          <Inline gap={8} align="center">
            <Icon name={startMode === 'dependency' ? 'Git' : 'Clock'} size="sm" />
            <div className={styles.previewText}>
              <div className={styles.title}>
                {input.trim() || uiText('task-workflow.task.without.explicit.input.3b22c2')}
              </div>
              <Inline gap={6} align="center" wrap className={styles.previewMeta}>
                <span>{startModeLabel(startMode)}</span>
                {selectedDependency && (
                  <span>
                    {uiText('components.depends.on.6f80dc')} {toShortId(selectedDependency.id)}
                  </span>
                )}
                {selectedTargetStep && (
                  <span>
                    {uiText('task-workflow.until.6a471d')} {selectedTargetStep.name}
                  </span>
                )}
                {selectedInitialStep && (
                  <span>
                    {uiText('components.column.b101ec')} {selectedInitialStep.name}
                  </span>
                )}
              </Inline>
            </div>
            <span className={styles.previewStatus}>
              <StatusChip status="queued" />
            </span>
          </Inline>
        </div>
      )}

      {(localError || (startMode === 'dependency' && dependencyOptions.length === 0)) && (
        <div
          id={errorId}
          role="alert"
          className={styles.formError}
          style={{ color: localError ? 'var(--lk-err)' : 'var(--lk-fg-2)' }}
        >
          {localError ?? uiText('task-workflow.there.are.no.previous.tasks.to.wait.for.create.575fa4')}
        </div>
      )}

      {!inline && (
        <div
          className={styles.footerActions}
          style={{ justifyContent: isInlineDock ? 'flex-end' : 'space-between' }}
        >
          <Inline
            gap={8} align="stretch" justify="end" wrap
          >
            {!isInlineDock && (
              <Button size="sm" disabled={disabled || !hasDraft || createTask.isPending} onClick={reset}>
                {uiText('task-workflow.clear.765fbe')}
              </Button>
            )}
            {!isInlineDock && (
              <Button variant="ghost" size="sm" disabled={!canCreate} onClick={() => submit(false)} aria-describedby={localError ? errorId : undefined}>
                <Icon name="Plus" size="sm" /> {createTask.isPending ? uiText('components.creating.b7fa87') : uiText('projects.create.task.5fdd2e')}
              </Button>
            )}
            {!isInlineDock && showLocalOverride && (
              <Button
                variant="ghost"
                size="sm"
                disabled={!canAutoStart}
                onClick={() => submit(true, { executionVenue: 'local' })}
                aria-describedby={localError ? errorId : undefined}
              >
                {uiText('task-workflow.run.locally.short')}
              </Button>
            )}
            {!isInlineDock && (
              <Button variant="primary" size="sm" disabled={!canAutoStart} onClick={() => submit(true)} aria-describedby={localError ? errorId : undefined}>
                <Icon name="Play" size="sm" /> {createTask.isPending ? uiText('components.running.46c6dc') : uiText('task-workflow.run.task.7579ac')}
              </Button>
            )}
          </Inline>
        </div>
      )}
    </div>
  );
}

function AdvancedTaskOptions({
  formId,
  startMode,
  setStartMode,
  dependsOnTaskId,
  setDependsOnTaskId,
  targetStepId,
  setTargetStepId,
  startStepId,
  setStartStepId,
  controlsDisabled,
  dependencyOptions,
  steps,
  agencyName,
  dependencyHelpId,
  targetStepHelpId,
  initialStepHelpId,
  compact = false,
}: {
  formId: string;
  startMode: StartMode;
  setStartMode: (mode: StartMode) => void;
  dependsOnTaskId: string;
  setDependsOnTaskId: (value: string) => void;
  targetStepId: string;
  setTargetStepId: (value: string) => void;
  startStepId: string;
  setStartStepId: (value: string) => void;
  controlsDisabled: boolean;
  dependencyOptions: TaskLike[];
  steps: Array<{ id: string; name: string }>;
  agencyName: string;
  dependencyHelpId: string;
  targetStepHelpId: string;
  initialStepHelpId: string;
  compact?: boolean;
}) {
  return (
    <Panel
      as="section"
      radius={8}
      tone="muted"
      className={styles.advancedPanel}
      data-compact={compact}
    >
      <div>
        <div className={styles.title}>{uiText('task-workflow.execution.settings.2f903f')}</div>
        <div className={`${styles.helpText} ${styles.helpTextSpaced}`}>{uiText('task-workflow.set.when.the.task.starts.and.which.workflow.column.f3e990')}</div>
      </div>
      <fieldset className={styles.fieldset}>
        <legend className={`${styles.labelText} ${styles.legend}`}>{uiText('components.when.to.start.44c781')}</legend>
        <Inline gap={6} align="stretch" wrap>
          <ModeButton
            label={uiText('components.start.normally.550dd4')}
            active={startMode === 'manual'}
            disabled={controlsDisabled}
            onClick={() => setStartMode('manual')}
          />
          <ModeButton
            label={uiText('task-workflow.after.another.task.74400c')}
            active={startMode === 'dependency'}
            disabled={controlsDisabled}
            onClick={() => setStartMode('dependency')}
          />
        </Inline>
      </fieldset>

      <div className={styles.fieldGrid}>
        {startMode === 'dependency' && (
          <>
            <Field
              label={uiText('components.wait.for.task.6784e5')}
              htmlFor={`${formId}-dependency`}
              help={uiText('task-workflow.the.new.task.starts.only.after.this.reference.825610')}
              helpId={dependencyHelpId}
            >
              <select
                className="lk-select lk-control-compact"
                id={`${formId}-dependency`}
                value={dependsOnTaskId}
                onChange={(event) => setDependsOnTaskId(event.target.value)}
                disabled={controlsDisabled || dependencyOptions.length === 0}
                aria-describedby={dependencyHelpId}
                style={inputStyle}
              >
                <option value="">
                  {dependencyOptions.length === 0 ? uiText('task-workflow.no.tasks.available.515ca8') : uiText('task-workflow.select.a.task.572638')}
                </option>
                {dependencyOptions.map((task) => (
                  <option key={task.id} value={task.id}>
                    {toShortId(task.id)} · {taskLabel(task, agencyName || uiText('components.task.839905'))}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label={uiText('task-workflow.condition.db4792')}
              htmlFor={`${formId}-target-step`}
              help={uiText('task-workflow.without.a.selected.column.the.dependency.waits.for.the.5ca061')}
              helpId={targetStepHelpId}
            >
              <select
                className="lk-select lk-control-compact"
                id={`${formId}-target-step`}
                value={targetStepId}
                onChange={(event) => setTargetStepId(event.target.value)}
                disabled={controlsDisabled || !dependsOnTaskId}
                aria-describedby={targetStepHelpId}
                style={inputStyle}
              >
                <option value="">{uiText('console.task.completed.deea87')}</option>
                {steps.map((step) => (
                  <option key={step.id} value={step.id}>
                    {step.name}
                  </option>
                ))}
              </select>
            </Field>
          </>
        )}
        <Field
          label={uiText('components.initial.column.20e62b')}
          htmlFor={`${formId}-initial-step`}
          help={uiText('task-workflow.choose.a.column.to.start.outside.the.first.step.e0ff60')}
          helpId={initialStepHelpId}
        >
          <select
            className="lk-select lk-control-compact"
            id={`${formId}-initial-step`}
            value={startStepId}
            onChange={(event) => setStartStepId(event.target.value)}
            disabled={controlsDisabled}
            aria-describedby={initialStepHelpId}
            style={inputStyle}
          >
            <option value="">{uiText('task-workflow.agency.default.entry.2c3439')}</option>
            {steps.map((step) => (
              <option key={step.id} value={step.id}>
                {step.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
    </Panel>
  );
}

function Field({ label, htmlFor, help, helpId, children }: { label: string; htmlFor: string; help: string; helpId: string; children: ReactNode }) {
  return (
    <Stack gap={6} className={styles.field}>
      <label htmlFor={htmlFor} className={styles.labelText}>
        {label}
      </label>
      {children}
      <span id={helpId} className={styles.helpText}>
        {help}
      </span>
    </Stack>
  );
}

function ModeButton({ label, active, disabled, onClick }: { label: string; active: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={styles.modeButton}
      data-active={active}
      data-disabled={disabled}
    >
      {label}
    </button>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <Stack align="end" className={styles.metric}>
      <Text as="span" size={10} tone="subtle">{label}</Text>
      <span className={styles.metricValue}>{value}</span>
    </Stack>
  );
}

function startModeLabel(mode: StartMode): string {
  if (mode === 'dependency') return uiText('task-workflow.waiting.for.dependency.609554');
  return uiText('task-workflow.no.dependency.1ad6a2');
}
