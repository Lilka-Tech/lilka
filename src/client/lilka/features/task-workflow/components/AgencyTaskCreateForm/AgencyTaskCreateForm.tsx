import { type CSSProperties, type ReactNode, type RefObject, useEffect, useId, useMemo, useState } from 'react';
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

const shellStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-panel-solid)',
  boxShadow: 'var(--lk-sh-1)',
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
};

const fieldGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))',
  gap: 10,
};

const labelTextStyle: CSSProperties = {
  fontSize: 10.5,
  color: 'var(--lk-fg-3)',
  fontWeight: 700,
  textTransform: 'uppercase',
  lineHeight: 1.35,
};

const helpTextStyle: CSSProperties = {
  fontSize: 11.5,
  lineHeight: 1.45,
  color: 'var(--lk-fg-3)',
  overflowWrap: 'anywhere',
};

const modeButtonStyle: CSSProperties = {
  flex: 1,
  minWidth: 'min(100%, 96px)',
  minHeight: 44,
  padding: '7px 10px',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg-3)',
  cursor: 'pointer',
  fontSize: 12,
  fontWeight: 650,
  fontFamily: 'var(--lk-ff)',
  lineHeight: 1.25,
  textAlign: 'center',
  overflowWrap: 'anywhere',
};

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
      style={{
        ...shellStyle,
        minWidth: 0,
        padding: isInlineDock ? 0 : 14,
        border: isInlineDock ? 'none' : shellStyle.border,
        background: isInlineDock ? 'transparent' : shellStyle.background,
        boxShadow: isInlineDock ? 'none' : shellStyle.boxShadow,
        opacity: disabled ? 0.65 : 1,
      }}
      aria-busy={createTask.isPending}
    >
      {!isInlineDock && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div
              style={{
                fontSize: 12.5,
                fontWeight: 750,
                color: 'var(--lk-fg)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {agencyName || uiText('components.agency.0a20ba')}
            </div>
            <div
              style={{
                fontSize: 10.5,
                color: 'var(--lk-fg-3)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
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
        </div>
      )}

      <label
        style={{
          display: 'flex',
          flexDirection: isInlineDock && !sidebarDock ? 'row' : 'column',
          gap: sidebarDock ? 8 : isInlineDock ? 10 : 6,
          alignItems: isInlineDock ? 'stretch' : undefined,
        }}
      >
        {!isInlineDock && <span style={labelTextStyle}>{uiText('task-workflow.main.input.ae011a')}</span>}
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
          <div style={{ display: 'flex', gap: 8, alignSelf: 'stretch', flexWrap: 'wrap' }}>
            {showLocalOverride && (
              <Button
                variant="ghost"
                size="sm"
                disabled={!canAutoStart}
                onClick={() => submit(true, { executionVenue: 'local' })}
                aria-describedby={localError ? errorId : undefined}
                style={{ flex: 1, minWidth: 120 }}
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
              style={{ flex: 1, minWidth: 132 }}
            >
              <Icon name="Play" size="sm" /> {createTask.isPending ? uiText('components.running.46c6dc') : uiText('task-workflow.run.task.7579ac')}
            </Button>
          </div>
        )}
        {!isInlineDock && (
          <span id={inputHelpId} style={helpTextStyle}>
            {uiText('task-workflow.can.be.left.empty.the.task.will.start.with.925d29')}
          </span>
        )}
        {!isInlineDock && attachments.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
            {attachments.map((a) => (
              <FileAttachmentChip
                key={a.id}
                name={a.name}
                extension={a.extension}
                onRemove={() => setAttachments((atts) => atts.filter((x) => x.id !== a.id))}
              />
            ))}
          </div>
        )}
        {!isInlineDock && (
          <div style={{ marginTop: 4 }}>
            <AttachmentPicker filesOnly disabled={controlsDisabled} onAttachmentsSelected={(next) => setAttachments((prev) => [...prev, ...next])} />
          </div>
        )}
      </label>

      {sidebarDock ? (
        <section
          aria-label={uiText('task-workflow.configure.execution.and.attachments.a0b790')}
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            padding: 14,
            background: 'var(--lk-panel-solid)',
            border: '1px solid var(--lk-border)',
            borderRadius: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13, fontWeight: 700, color: 'var(--lk-fg)' }}>
            <Icon name="Settings" size="sm" /> {uiText('task-workflow.execution.and.attachments.2a72cd')}
          </div>
          {attachments.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {attachments.map((attachment) => (
                <FileAttachmentChip
                  key={attachment.id}
                  name={attachment.name}
                  extension={attachment.extension}
                  onRemove={() => setAttachments((items) => items.filter((item) => item.id !== attachment.id))}
                />
              ))}
            </div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <AttachmentPicker filesOnly disabled={controlsDisabled} onAttachmentsSelected={(next) => setAttachments((current) => [...current, ...next])} />
            {worktrees?.repositories.length ? (
              <button
                type="button"
                role="switch"
                aria-checked={isolatedWorkspace}
                disabled={controlsDisabled}
                onClick={() => setIsolatedWorkspace((value) => !value)}
                style={{
                  height: 28,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 7,
                  padding: '0 8px',
                  border: `1px solid ${isolatedWorkspace ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
                  borderRadius: 6,
                  background: isolatedWorkspace ? 'var(--lk-accent-soft)' : 'transparent',
                  color: isolatedWorkspace ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
                  cursor: controlsDisabled ? 'not-allowed' : 'pointer',
                  fontSize: 11,
                  fontWeight: 650,
                }}
              >
                <Icon name="Git" size="sm" style={{ width: 13, height: 13 }} />
                <span>{uiText('components.separate.worktree.25fb9a')}</span>
                <span
                  aria-hidden
                  style={{
                    width: 24,
                    height: 14,
                    padding: 2,
                    borderRadius: 999,
                    boxSizing: 'border-box',
                    background: isolatedWorkspace ? 'var(--lk-accent)' : 'var(--lk-bg-4)',
                    display: 'flex',
                    justifyContent: isolatedWorkspace ? 'flex-end' : 'flex-start',
                  }}
                >
                  <span style={{ width: 10, height: 10, borderRadius: '50%', background: 'white' }} />
                </span>
              </button>
            ) : null}
            {isolatedWorkspace
              ? worktrees?.repositories.map((repository) => (
                  <label
                    key={repository.repositoryPath}
                    title={repository.repositoryRelativePath}
                    style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0, maxWidth: 220 }}
                  >
                    {worktrees.repositories.length > 1 ? (
                      <span style={{ maxWidth: 70, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 10, color: 'var(--lk-fg-3)' }}>
                        {repository.repositoryRelativePath}
                      </span>
                    ) : null}
                    <select
                      className="lk-select lk-control-compact"
                      aria-label={`${uiText('chat.worktreeBaseTitle')} · ${repository.repositoryRelativePath}`}
                      value={(workspacePaths[repository.repositoryPath] ?? '').replace(/^__new__:/, '')}
                      onChange={(event) => setWorkspacePaths((current) => ({ ...current, [repository.repositoryPath]: `__new__:${event.target.value}` }))}
                      style={{ height: 28, minHeight: 28, minWidth: 110, maxWidth: 150, paddingBlock: 0, fontSize: 11 }}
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
          </div>
          <div style={{ borderTop: '1px solid var(--lk-border)', paddingTop: 8, fontSize: 11.5, color: 'var(--lk-fg-3)' }}>
            <button
              type="button"
              aria-expanded={taskAdvancedOpen}
              onClick={() => setTaskAdvancedOpen((value) => !value)}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '2px 0',
                border: 0,
                background: 'transparent',
                color: 'var(--lk-fg-2)',
                cursor: 'pointer',
                font: 'inherit',
                fontWeight: 650,
                textAlign: 'left',
              }}
            >
              <Icon
                name="Chev"
                size="sm"
                style={{ width: 14, height: 14, transform: taskAdvancedOpen ? 'rotate(0deg)' : 'rotate(-90deg)', transition: 'transform 140ms ease' }}
              />
              <span>{uiText('task-workflow.advanced.options.short')}</span>
            </button>
            {taskAdvancedOpen ? (
              <div style={{ paddingTop: 9 }}>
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
        </section>
      ) : isInlineDock ? (
        <details
          style={{
            fontSize: 12,
            color: 'var(--lk-fg-3)',
            border: '1px solid var(--lk-border)',
            borderRadius: 8,
            background: 'var(--lk-bg)',
          }}
        >
          <summary
            style={{
              cursor: 'pointer',
              fontWeight: 650,
              color: 'var(--lk-fg-2)',
              padding: '9px 11px',
            }}
          >
            {uiText('task-workflow.configure.execution.and.attachments.a0b790')}
          </summary>
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              padding: '2px 11px 11px',
            }}
          >
            {attachments.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {attachments.map((a) => (
                  <FileAttachmentChip
                    key={a.id}
                    name={a.name}
                    extension={a.extension}
                    onRemove={() => setAttachments((atts) => atts.filter((x) => x.id !== a.id))}
                  />
                ))}
              </div>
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
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            padding: 10,
            border: '1px solid var(--lk-border)',
            borderRadius: 10,
            background: isolatedWorkspace ? 'color-mix(in oklab, var(--lk-accent) 7%, var(--lk-bg-2))' : 'var(--lk-bg-2)',
          }}
        >
          <button
            type="button"
            role="switch"
            aria-checked={isolatedWorkspace}
            disabled={controlsDisabled}
            onClick={() => setIsolatedWorkspace((value) => !value)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              width: '100%',
              padding: 0,
              border: 0,
              background: 'transparent',
              color: 'inherit',
              textAlign: 'left',
              cursor: controlsDisabled ? 'not-allowed' : 'pointer',
            }}
          >
            <Icon name="Git" size="sm" style={{ color: isolatedWorkspace ? 'var(--lk-accent)' : 'var(--lk-fg-3)', flexShrink: 0 }} />
            <span style={{ flex: 1, minWidth: 0 }}>
              <strong style={{ display: 'block', fontSize: 11.5, color: 'var(--lk-fg)' }}>{uiText('components.separate.worktree.25fb9a')}</strong>
              <span style={{ display: 'block', marginTop: 2, fontSize: 10.5, color: 'var(--lk-fg-3)' }}>
                {isolatedWorkspace
                  ? uiText('task-workflow.creates.isolated.worktree.short')
                  : uiText('task-workflow.uses.the.project.s.current.workspace.b4f684')}
              </span>
            </span>
            <span
              aria-hidden
              style={{
                width: 30,
                height: 18,
                padding: 2,
                borderRadius: 999,
                boxSizing: 'border-box',
                background: isolatedWorkspace ? 'var(--lk-accent)' : 'var(--lk-bg-4)',
                display: 'flex',
                justifyContent: isolatedWorkspace ? 'flex-end' : 'flex-start',
                flexShrink: 0,
              }}
            >
              <span style={{ width: 14, height: 14, borderRadius: '50%', background: 'white', boxShadow: '0 1px 2px rgba(0,0,0,.35)' }} />
            </span>
          </button>
          {isolatedWorkspace ? (
            <>
              <Button type="button" variant="ghost" size="sm" onClick={() => setWorkspaceAdvancedOpen((value) => !value)}>
                {workspaceAdvancedOpen ? uiText('task-workflow.hide.bases.e18a86') : uiText('task-workflow.advanced.edit.bases.53a3c8')}
              </Button>
              {workspaceAdvancedOpen
                ? worktrees.repositories.map((repository) => (
                    <label
                      key={repository.repositoryPath}
                      style={{ display: 'grid', gridTemplateColumns: 'minmax(70px, 1fr) minmax(150px, 2fr)', gap: 6, alignItems: 'center', fontSize: 11 }}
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
                    </label>
                  ))
                : null}
            </>
          ) : null}
        </div>
      ) : null}

      {sidebarDock && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {showLocalOverride && (
            <Button
              variant="ghost"
              size="sm"
              disabled={!canAutoStart}
              onClick={() => submit(true, { executionVenue: 'local' })}
              aria-describedby={localError ? errorId : undefined}
              style={{ flex: 1, justifyContent: 'center' }}
            >
              {uiText('task-workflow.run.locally.short')}
            </Button>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 8 }}>
            <Button
              variant="primary"
              size="sm"
              disabled={!canAutoStart}
              onClick={() => submit(true)}
              aria-describedby={localError ? errorId : undefined}
              style={{ justifyContent: 'center' }}
            >
              <Icon name="Play" size="sm" /> {createTask.isPending ? uiText('components.running.46c6dc') : uiText('task-workflow.run.short')}
            </Button>
            <Button
              variant="default"
              size="sm"
              disabled={!canAutoStart}
              onClick={() => submit(true, { stayOnForm: true })}
              aria-describedby={localError ? errorId : undefined}
              style={{ justifyContent: 'center' }}
            >
              <Icon name="Plus" size="sm" /> {uiText('task-workflow.run.and.add.short')}
            </Button>
          </div>
        </div>
      )}

      {showPreviewCard && (
        <div
          style={{
            border: '1px solid var(--lk-border)',
            borderRadius: 8,
            background: 'var(--lk-bg)',
            boxShadow: 'inset 0 0 0 1px color-mix(in oklab, var(--lk-accent) 18%, transparent)',
            padding: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Icon name={startMode === 'dependency' ? 'Git' : 'Clock'} size="sm" />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div
                style={{
                  fontSize: 12.5,
                  fontWeight: 750,
                  color: 'var(--lk-fg)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {input.trim() || uiText('task-workflow.task.without.explicit.input.3b22c2')}
              </div>
              <div
                style={{
                  marginTop: 4,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  flexWrap: 'wrap',
                  fontSize: 10.5,
                  color: 'var(--lk-fg-3)',
                }}
              >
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
              </div>
            </div>
            <span style={{ flexShrink: 0 }}>
              <StatusChip status="queued" />
            </span>
          </div>
        </div>
      )}

      {(localError || (startMode === 'dependency' && dependencyOptions.length === 0)) && (
        <div
          id={errorId}
          role="alert"
          style={{
            color: localError ? 'var(--lk-err)' : 'var(--lk-fg-2)',
            fontSize: 12,
            lineHeight: 1.45,
            overflowWrap: 'anywhere',
          }}
        >
          {localError ?? uiText('task-workflow.there.are.no.previous.tasks.to.wait.for.create.575fa4')}
        </div>
      )}

      {!inline && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: isInlineDock ? 'flex-end' : 'space-between',
            gap: 8,
            flexWrap: 'wrap',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              gap: 8,
              flexWrap: 'wrap',
            }}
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
          </div>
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
    <section
      style={{
        border: '1px solid var(--lk-border)',
        borderRadius: 8,
        background: 'var(--lk-bg-2)',
        padding: compact ? 9 : 11,
        display: 'flex',
        flexDirection: 'column',
        gap: compact ? 9 : 12,
      }}
    >
      <div>
        <div style={{ fontSize: 12.5, fontWeight: 750, color: 'var(--lk-fg)' }}>{uiText('task-workflow.execution.settings.2f903f')}</div>
        <div style={{ ...helpTextStyle, marginTop: 2 }}>{uiText('task-workflow.set.when.the.task.starts.and.which.workflow.column.f3e990')}</div>
      </div>
      <fieldset style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <legend style={{ ...labelTextStyle, marginBottom: 6 }}>{uiText('components.when.to.start.44c781')}</legend>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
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
        </div>
      </fieldset>

      <div style={fieldGridStyle}>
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
    </section>
  );
}

function Field({ label, htmlFor, help, helpId, children }: { label: string; htmlFor: string; help: string; helpId: string; children: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      <label htmlFor={htmlFor} style={labelTextStyle}>
        {label}
      </label>
      {children}
      <span id={helpId} style={helpTextStyle}>
        {help}
      </span>
    </div>
  );
}

function ModeButton({ label, active, disabled, onClick }: { label: string; active: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      style={{
        ...modeButtonStyle,
        borderColor: active ? 'var(--lk-accent)' : 'var(--lk-border)',
        background: active ? 'var(--lk-accent-soft)' : 'var(--lk-bg)',
        color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.72 : 1,
      }}
    >
      {label}
    </button>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-end',
        minWidth: 34,
      }}
    >
      <span style={{ fontSize: 10, color: 'var(--lk-fg-4)' }}>{label}</span>
      <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--lk-fg)' }}>{value}</span>
    </div>
  );
}

function startModeLabel(mode: StartMode): string {
  if (mode === 'dependency') return uiText('task-workflow.waiting.for.dependency.609554');
  return uiText('task-workflow.no.dependency.1ad6a2');
}
