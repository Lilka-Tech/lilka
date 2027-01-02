import { type RefObject, useId, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { type AttachmentItem, AttachmentPicker } from '@/client/lilka/components/molecules/AttachmentPicker';
import { FileAttachmentChip } from '@/client/lilka/components/molecules/FileAttachmentChip';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { StatusChip } from '@/client/lilka/components/molecules/StatusChip';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Panel } from '@/client/lilka/components/ui/panel';
import { Text } from '@/client/lilka/components/ui/text';
import { type TaskLike, upsertTaskCache } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { useOptionalAgencyKanban } from '@/client/lilka/hooks/AgencyKanbanContext';
import { useAgencyKanban } from '@/client/lilka/hooks/useAgencyKanban';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import styles from './AgencyTaskCreateForm.module.css';

export interface AgencyTaskCreateFormProps {
  agencyId: string;
  projectId?: string | null;
  /** Kept temporarily for callers migrating from task-owned worktrees. */
  repositoryPath?: string | null;
  disabled?: boolean;
  compact?: boolean;
  /** Minimal inline UI for agencies monitor pane. */
  chatDock?: boolean;
  /** Alias of `chatDock` for project agencies surfaces. */
  inline?: boolean;
  /** Stacked composer used in the Line tasks panel. */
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
  const { agencyName, currentVersionLabel, steps, running, done, errored } = kanban;
  const [title, setTitle] = useState('');
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [localError, setLocalError] = useState<string | null>(null);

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
      setTitle('');
      setInput('');
      setAttachments([]);
      setLocalError(null);
    },
    onError: (err) => {
      const message = err.message ?? uiText('task-workflow.failed.to.create.task.5a5fe6');
      setLocalError(message);
      onError?.(message);
    },
  });

  const invalidAggregators = useMemo(
    () => steps.filter((step) => !step.parentId && Boolean(step.subAgencyId || step.parallelChildren?.length) && step.allowedNextStepIds.length !== 1),
    [steps],
  );
  const canCreate = !disabled && !createTask.isPending;
  const canAutoStart = canCreate && invalidAggregators.length === 0;
  const hasDraft = Boolean(title.trim() || input.trim() || attachments.length > 0);
  const controlsDisabled = disabled || createTask.isPending;
  const titleInputId = `${formId}-title`;
  const inputHelpId = `${formId}-input-help`;
  const errorId = `${formId}-error`;

  const submit = async (autoStart: boolean, options: { stayOnForm?: boolean; openNewConversation?: boolean } = {}) => {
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
      onLaunchAnimation(title.trim() || input);
    }
    createTask.mutate({
      type: TaskType.AGENCY,
      agencyId,
      projectId: projectId || undefined,
      title: title.trim() || undefined,
      input: input.trim() || undefined,
      attachments: attachments.map((a) => ({
        path: a.path || (a.file as { path?: string } | undefined)?.path || a.name,
        mimeType: a.mimeType,
      })),
      autoStart,
      workspace: projectId ? { mode: 'current' as const } : undefined,
      executionVenue: 'local',
      ...options,
    } as Parameters<typeof createTask.mutate>[0] & {
      stayOnForm?: boolean;
      openNewConversation?: boolean;
    });
  };

  const reset = () => {
    setTitle('');
    setInput('');
    setAttachments([]);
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

      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
        <label htmlFor={titleInputId} className={styles.labelText}>
          {uiText('task-workflow.taskTitleLabel')}
        </label>
        <input
          id={titleInputId}
          type="text"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={uiText('task-workflow.taskTitlePlaceholder')}
          disabled={controlsDisabled}
          style={{
            ...inputStyle,
            height: 34,
            padding: '0 10px',
          }}
        />
      </div>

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
          </Inline>
        </Panel>
      ) : isInlineDock ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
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
        </div>
      ) : null}

      {sidebarDock && (
        <Stack gap={8}>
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
            <Icon name="Clock" size="sm" />
            <div className={styles.previewText}>
              <div className={styles.title}>{title.trim() || input.trim() || uiText('task-workflow.task.without.explicit.input.3b22c2')}</div>
              <Inline gap={6} align="center" wrap className={styles.previewMeta}>
                <span>{uiText('components.start.normally.550dd4')}</span>
              </Inline>
            </div>
            <span className={styles.previewStatus}>
              <StatusChip status="queued" />
            </span>
          </Inline>
        </div>
      )}

      {localError && (
        <div id={errorId} role="alert" className={styles.formError} style={{ color: 'var(--lk-err)' }}>
          {localError}
        </div>
      )}

      {!inline && (
        <div className={styles.footerActions} style={{ justifyContent: isInlineDock ? 'flex-end' : 'space-between' }}>
          <Inline gap={8} align="stretch" justify="end" wrap>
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

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <Stack gap={2} className={styles.metric}>
      <Text as="span" size={10} weight={700} tone="muted" className={styles.labelText}>
        {label}
      </Text>
      <Text as="span" size={13} weight={700} tone="default" className={styles.metricValue}>
        {value}
      </Text>
    </Stack>
  );
}
