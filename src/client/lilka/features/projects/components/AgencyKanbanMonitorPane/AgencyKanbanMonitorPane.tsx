import { type CSSProperties, useCallback, useRef, useState } from 'react';
import type { TaskLike } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import type { StepExecutionCardData } from '@/client/lilka/features/console/views/AgenciesView/RunColumn';
import { RunColumn, TaskLaunchFlyAnimation } from '@/client/lilka/features/console/views/AgenciesView/RunColumn';
import { AgencyTaskCreateForm } from '@/client/lilka/features/task-workflow/components/AgencyTaskCreateForm';
import { AgencyKanbanProvider } from '@/client/lilka/hooks/AgencyKanbanContext';
import { useAgencyKanban } from '@/client/lilka/hooks/useAgencyKanban';

const rootStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  minWidth: 0,
  background: 'var(--lk-bg)',
};

const taskFormBarStyle: CSSProperties = {
  flexShrink: 0,
  padding: '12px clamp(12px, 4vw, 20px)',
  borderTop: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  maxHeight: 'min(44vh, 420px)',
  overflowY: 'auto',
};

const kanbanStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  gap: 12,
  padding: 'clamp(12px, 4vw, 20px)',
  overflowX: 'auto',
  minHeight: 0,
  background: 'color-mix(in srgb, var(--lk-bg-2) 72%, var(--lk-bg))',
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
  const { columns, steps, isLoading, refetch, agencyName, integrateTask, isIntegrating } = kanban;

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const firstColumnRef = useRef<HTMLElement>(null);
  const [flyAnimation, setFlyAnimation] = useState<{ text: string; from: DOMRect; to: DOMRect } | null>(null);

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
    const column = firstColumnRef.current;
    if (!textarea || !column) return;

    setFlyAnimation({
      text: trimmed,
      from: textarea.getBoundingClientRect(),
      to: column.getBoundingClientRect(),
    });
  }, []);

  return (
    <section style={rootStyle} aria-live="polite" aria-label={`Kanban da agência ${agencyName || 'Agência'}`}>
      <div style={kanbanStyle}>
        {isLoading && steps.length === 0 && <div style={{ margin: 'auto', color: 'var(--lk-fg-3)', fontSize: 12.5 }}>Carregando…</div>}
        {!isLoading && steps.length === 0 && (
          <div style={{ margin: 'auto', color: 'var(--lk-fg-3)', fontSize: 12.5, textAlign: 'center', maxWidth: 360, lineHeight: 1.45 }}>
            Nenhum passo definido para esta agência.
          </div>
        )}
        {columns.map((column, index) => (
          <RunColumn
            key={column.stepId}
            variant="monitor"
            data={column}
            columnRef={index === 0 ? firstColumnRef : undefined}
            onOpenExecution={handleSelectTask}
            onIntegrate={(_taskId, scopeId) => integrateTask(scopeId)}
            isIntegrating={isIntegrating}
          />
        ))}
      </div>

      {!archived && showTaskForm && (
        <div style={taskFormBarStyle}>
          <AgencyKanbanProvider value={kanban}>
            <AgencyTaskCreateForm
              agencyId={agencyId}
              projectId={projectId}
              inline
              textareaRef={textareaRef}
              onLaunchAnimation={triggerLaunchAnimation}
              onCreated={(task) => {
                refetch();
                onTaskCreated?.(task);
              }}
            />
          </AgencyKanbanProvider>
        </div>
      )}

      {flyAnimation && <TaskLaunchFlyAnimation text={flyAnimation.text} from={flyAnimation.from} to={flyAnimation.to} onDone={() => setFlyAnimation(null)} />}
    </section>
  );
}
