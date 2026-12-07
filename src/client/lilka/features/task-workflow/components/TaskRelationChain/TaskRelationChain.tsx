import { Icon } from '@/client/lilka/components/atoms/Icon';
import { StatusChip } from '@/client/lilka/components/molecules/StatusChip';
import { mapTaskStatus, type TaskLike, taskLabel, toShortId } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { t as uiText } from '@/client/lilka/i18n';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import styles from './TaskRelationChain.module.css';

export interface TaskRelationChainProps {
  task: TaskLike;
  relatedTasks: TaskLike[];
  agencyName?: string;
  onSelectTask?: (taskId: string) => void;
}

function resolveTask(tasks: TaskLike[], taskId: string | null | undefined): TaskLike | null {
  if (!taskId) return null;
  return tasks.find((item) => item.id === taskId) ?? null;
}

function TaskChainRow({
  label,
  relatedTask,
  agencyName,
  onSelect,
}: {
  label: string;
  relatedTask: TaskLike;
  agencyName?: string;
  onSelect?: (taskId: string) => void;
}) {
  const content = (
    <>
      <div className={styles.rowContent}>
        <Text as="div" size={10} weight={700} tone="muted" className={styles.label}>{label}</Text>
        <div className={styles.taskName}>
          {taskLabel(relatedTask, agencyName ?? uiText('components.task.839905'))}
        </div>
        <Inline gap={6} align="center" wrap className={styles.meta}>
          <span className={styles.mono}>{toShortId(relatedTask.id)}</span>
        </Inline>
      </div>
      <StatusChip status={mapTaskStatus(relatedTask.status)} />
    </>
  );

  if (onSelect) {
    return (
      <button
        type="button"
        onClick={() => onSelect(relatedTask.id)}
        className={styles.rowButton}
      >
        {content}
      </button>
    );
  }

  return <div className={styles.row}>{content}</div>;
}

export function TaskRelationChain({ task, relatedTasks, agencyName, onSelectTask }: TaskRelationChainProps) {
  const parentDependency = resolveTask(relatedTasks, task.dependsOnTaskId);
  const spawnedBy = resolveTask(relatedTasks, task.spawnedByTaskId);
  const spawnedChildren = relatedTasks.filter((item) => item.spawnedByTaskId === task.id);
  const dependencyChildren = relatedTasks.filter((item) => item.dependsOnTaskId === task.id && item.id !== task.id);

  const hasRelations = Boolean(parentDependency || spawnedBy || spawnedChildren.length > 0 || dependencyChildren.length > 0);
  if (!hasRelations) return null;

  const uniqueDependencyChildren = dependencyChildren.filter((child) => !spawnedChildren.some((spawned) => spawned.id === child.id));

  return (
    <div className={styles.panel}>
      <Inline gap={6} align="center" className={styles.chainTitle}>
        <Icon name="Agency" size="sm" />

        {uiText('components.task.chain.3e269a')}
      </Inline>

      {spawnedBy && <TaskChainRow label={uiText('components.created.during.da0505')} relatedTask={spawnedBy} agencyName={agencyName} onSelect={onSelectTask} />}
      {parentDependency && parentDependency.id !== spawnedBy?.id && (
        <TaskChainRow
          label={uiText('task-workflow.waits.for.completion.of.af18ed')}
          relatedTask={parentDependency}
          agencyName={agencyName}
          onSelect={onSelectTask}
        />
      )}

      {spawnedChildren.map((child) => (
        <TaskChainRow key={child.id} label={uiText('task-workflow.agent.created.863a08')} relatedTask={child} agencyName={agencyName} onSelect={onSelectTask} />
      ))}

      {uniqueDependencyChildren.map((child) => (
        <TaskChainRow
          key={child.id}
          label={uiText('components.depends.on.this.task.550ac2')}
          relatedTask={child}
          agencyName={agencyName}
          onSelect={onSelectTask}
        />
      ))}
    </div>
  );
}
