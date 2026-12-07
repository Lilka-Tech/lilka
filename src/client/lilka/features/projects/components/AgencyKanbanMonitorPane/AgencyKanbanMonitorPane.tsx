import { type CSSProperties, useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Dialog } from '@/client/lilka/components/ui/dialog';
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
  onSelectTask: (taskId: string, card: StepExecutionCardData) => void;
  onTaskCreated?: (task: TaskLike) => void;
  showTaskForm?: boolean;
}

export function AgencyKanbanMonitorPane({ agencyId, projectId, onSelectTask, onTaskCreated, showTaskForm = true }: AgencyKanbanMonitorPaneProps) {
  const kanban = useAgencyKanban(agencyId, { subscribeToVisibleTasks: true, projectId });
  const { columns, steps, isLoading, agencyName, entryStepId } = kanban;

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const graphTargetRef = useRef<HTMLElement>(null);
  const [flyAnimation, setFlyAnimation] = useState<{ text: string; from: DOMRect; to: DOMRect } | null>(null);
  const [taskFormOpen, setTaskFormOpen] = useState(false);

  useEffect(() => {
    const onNewTask = () => {
      if (resolveWorkSurfaceFromFocus() !== 'agency') return;
      if (showTaskForm) setTaskFormOpen(true);
    };
    window.addEventListener(WORK_NEW_AGENCY_TASK_EVENT, onNewTask);
    return () => window.removeEventListener(WORK_NEW_AGENCY_TASK_EVENT, onNewTask);
  }, [showTaskForm]);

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

      {showTaskForm && (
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

          <div id="agency-task-create-surface">
            <Dialog
              open={taskFormOpen}
              onClose={() => setTaskFormOpen(false)}
              size="xl"
              title={uiText('projects.create.task.5fdd2e')}
              description={agencyName || uiText('components.agency.0a20ba')}
            >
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
            </Dialog>
          </div>
        </>
      )}

      {flyAnimation && <TaskLaunchFlyAnimation text={flyAnimation.text} from={flyAnimation.from} to={flyAnimation.to} onDone={() => setFlyAnimation(null)} />}
    </section>
  );
}
