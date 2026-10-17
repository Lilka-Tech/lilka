import { type CSSProperties, useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { BackgroundCanvas } from '@/client/lilka/features/appearance/backgrounds/BackgroundCanvas';
import { AgencyDagView } from '@/client/lilka/features/console/views/AgenciesView/DagView';
import type { TaskLike } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import type { StepExecutionCardData } from '@/client/lilka/features/console/views/AgenciesView/RunColumn';
import { TaskLaunchFlyAnimation } from '@/client/lilka/features/console/views/AgenciesView/RunColumn';
import { resolveWorkSurfaceFromFocus } from '@/client/lilka/features/projects/hooks/useWorkCtrlTShortcut';
import { AgencyTaskCreateForm } from '@/client/lilka/features/task-workflow/components/AgencyTaskCreateForm';
import { AgencyKanbanProvider } from '@/client/lilka/hooks/AgencyKanbanContext';
import { useAgencyKanban } from '@/client/lilka/hooks/useAgencyKanban';
import { t as uiText } from '@/client/lilka/i18n';
import { WORK_NEW_AGENCY_TASK_EVENT } from '@/client/lilka/lib/events';

const rootStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  minWidth: 0,
  position: 'relative',
  isolation: 'isolate',
  overflow: 'hidden',
  background: 'var(--lk-bg)',
};

const taskFormOverlayStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  zIndex: 4,
  display: 'grid',
  placeItems: 'center',
  padding: '24px 20px',
  background: 'color-mix(in srgb, var(--lk-bg) 18%, transparent)',
  backdropFilter: 'blur(6px)',
};

const taskFormDialogStyle: CSSProperties = {
  width: 'min(920px, 96%)',
  height: 'min(85%, 860px)',
  maxHeight: 'calc(100% - 48px)',
  display: 'flex',
  flexDirection: 'column',
  borderRadius: 12,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-panel-solid)',
  boxShadow: 'var(--lk-sh-3)',
  overflow: 'hidden',
  animation: 'lk-agency-task-form-expand 220ms cubic-bezier(0.2, 0.8, 0.2, 1)',
  transformOrigin: 'center center',
};

const taskFormBodyStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  padding: '16px clamp(16px, 4vw, 32px) 24px',
  overflowY: 'auto',
};

const graphStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  overflow: 'hidden',
  minHeight: 0,
  position: 'relative',
  zIndex: 1,
  background: 'transparent',
};

export interface AgencyKanbanMonitorPaneProps {
  agencyId: string;
  projectId: string;
  archived?: boolean;
  onSelectTask: (taskId: string, card: StepExecutionCardData) => void;
  onTaskCreated?: (task: TaskLike) => void;
  showTaskForm?: boolean;
}

export function AgencyKanbanMonitorPane({
  agencyId,
  projectId,
  archived = false,
  onSelectTask,
  onTaskCreated,
  showTaskForm = true,
}: AgencyKanbanMonitorPaneProps) {
  const kanban = useAgencyKanban(agencyId, { subscribeToVisibleTasks: !archived, archived, projectId });
  const { columns, steps, isLoading, agencyName, entryStepId } = kanban;

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const graphTargetRef = useRef<HTMLElement>(null);
  const [flyAnimation, setFlyAnimation] = useState<{ text: string; from: DOMRect; to: DOMRect } | null>(null);
  const [taskFormOpen, setTaskFormOpen] = useState(false);

  useEffect(() => {
    if (!taskFormOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setTaskFormOpen(false);
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [taskFormOpen]);

  useEffect(() => {
    const onNewTask = () => {
      if (resolveWorkSurfaceFromFocus() !== 'agency') return;
      if (!archived && showTaskForm) setTaskFormOpen(true);
    };
    window.addEventListener(WORK_NEW_AGENCY_TASK_EVENT, onNewTask);
    return () => window.removeEventListener(WORK_NEW_AGENCY_TASK_EVENT, onNewTask);
  }, [archived, showTaskForm]);

  const handleSelectTask = useCallback(
    (card: StepExecutionCardData) => {
      onSelectTask(card.taskId, card);
    },
    [onSelectTask],
  );

  const triggerLaunchAnimation = useCallback((text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;

    const textarea = textareaRef.current;
    const graph = graphTargetRef.current;
    if (!textarea || !graph) return;

    setFlyAnimation({
      text: trimmed,
      from: textarea.getBoundingClientRect(),
      to: graph.getBoundingClientRect(),
    });
  }, []);

  return (
    <section
      ref={graphTargetRef}
      data-work-surface="agency"
      style={rootStyle}
      aria-live="polite"
      aria-label={uiText('projects.operational.workflow.for.agency.c687cc', { value0: agencyName || uiText('components.agency.0a20ba') })}
    >
      <BackgroundCanvas />
      <div style={graphStyle}>
        {isLoading && steps.length === 0 && (
          <div style={{ margin: 'auto', color: 'var(--lk-fg-3)', fontSize: 12.5 }}>{uiText('components.loading.bca482')}</div>
        )}
        {!isLoading && steps.length === 0 && (
          <div style={{ margin: 'auto', color: 'var(--lk-fg-3)', fontSize: 12.5, textAlign: 'center', maxWidth: 360, lineHeight: 1.45 }}>
            {uiText('chat.no.steps.defined.for.this.agency.351094')}
          </div>
        )}
        {steps.length > 0 ? (
          <AgencyDagView
            mode="monitor"
            steps={steps}
            columns={columns}
            agents={[]}
            agencies={[]}
            entryStepId={entryStepId}
            onOpenExecution={handleSelectTask}
          />
        ) : null}
      </div>

      {!archived && showTaskForm && (
        <>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setTaskFormOpen(true)}
            leftIcon={<Icon name="Plus" size="sm" />}
            aria-expanded={taskFormOpen}
            aria-controls="agency-task-create-surface"
            style={{ position: 'absolute', right: 20, bottom: 20, zIndex: 3, boxShadow: '0 12px 32px color-mix(in oklab, var(--lk-accent) 30%, transparent)' }}
          >
            {uiText('projects.create.task.5fdd2e')}
          </Button>

          {taskFormOpen && (
            <div id="agency-task-create-surface" style={taskFormOverlayStyle} role="presentation">
              <style>{`@keyframes lk-agency-task-form-expand { from { opacity: 0; transform: scale(0.96); } to { opacity: 1; transform: scale(1); } } @media (prefers-reduced-motion: reduce) { #agency-task-create-surface [role="dialog"] { animation: none !important; } }`}</style>
              <div style={taskFormDialogStyle} role="dialog" aria-modal="true" aria-label={uiText('projects.create.task.5fdd2e')}>
                <div
                  style={{
                    minHeight: 48,
                    padding: '0 14px 0 20px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    borderBottom: '1px solid var(--lk-border)',
                    flexShrink: 0,
                  }}
                >
                  <div>
                    <strong style={{ display: 'block', fontSize: 13, color: 'var(--lk-fg)' }}>{uiText('projects.create.task.5fdd2e')}</strong>
                    <span style={{ display: 'block', marginTop: 2, fontSize: 11, color: 'var(--lk-fg-3)' }}>
                      {agencyName || uiText('components.agency.0a20ba')}
                    </span>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    iconOnly
                    onClick={() => setTaskFormOpen(false)}
                    aria-label={uiText('projects.close.task.creation.418d8e')}
                    title={uiText('components.close.7b2006')}
                  >
                    <Icon name="X" size="sm" />
                  </Button>
                </div>
                <div style={taskFormBodyStyle}>
                  <AgencyKanbanProvider value={kanban}>
                    <AgencyTaskCreateForm
                      agencyId={agencyId}
                      projectId={projectId}
                      sidebarDock
                      textareaRef={textareaRef}
                      onLaunchAnimation={triggerLaunchAnimation}
                      onCreated={(task, options) => {
                        onTaskCreated?.(task);
                        if (!options?.stayOnForm) setTaskFormOpen(false);
                      }}
                    />
                  </AgencyKanbanProvider>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {flyAnimation && <TaskLaunchFlyAnimation text={flyAnimation.text} from={flyAnimation.from} to={flyAnimation.to} onDone={() => setFlyAnimation(null)} />}
    </section>
  );
}
