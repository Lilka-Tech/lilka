import { type CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { StatusChip } from '@/client/lilka/components/molecules/StatusChip';
import { mapTaskStatus, type TaskLike, taskLabel, toShortId } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';

export interface TaskRelationChainProps {
  task: TaskLike;
  relatedTasks: TaskLike[];
  agencyName?: string;
  onSelectTask?: (taskId: string) => void;
}

const panelStyle: CSSProperties = {
  padding: 12,
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
};

const rowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  gap: 8,
  padding: '8px 0',
  borderBottom: '1px solid var(--lk-border)',
};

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
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.3, color: 'var(--lk-fg-3)', marginBottom: 4 }}>{label}</div>
        <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--lk-fg)', overflowWrap: 'anywhere' }}>{taskLabel(relatedTask, agencyName ?? 'Tarefa')}</div>
        <div style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 10.5, color: 'var(--lk-fg-3)' }}>
          <span style={{ fontFamily: 'var(--lk-ff-mono)' }}>{toShortId(relatedTask.id)}</span>
        </div>
      </div>
      <StatusChip status={mapTaskStatus(relatedTask.status)} />
    </>
  );

  if (onSelect) {
    return (
      <button
        type="button"
        onClick={() => onSelect(relatedTask.id)}
        style={{
          ...rowStyle,
          width: '100%',
          border: 0,
          borderBottom: '1px solid var(--lk-border)',
          background: 'transparent',
          cursor: 'pointer',
          textAlign: 'left',
          fontFamily: 'var(--lk-ff)',
          color: 'inherit',
        }}
      >
        {content}
      </button>
    );
  }

  return <div style={rowStyle}>{content}</div>;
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
    <div style={panelStyle}>
      <div
        style={{
          fontSize: 10,
          fontWeight: 700,
          textTransform: 'uppercase',
          letterSpacing: 0.3,
          color: 'var(--lk-fg-3)',
          marginBottom: 8,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
        }}
      >
        <Icon name="Agency" size="sm" />
        Cadeia de tasks
      </div>

      {spawnedBy && <TaskChainRow label="Criada durante" relatedTask={spawnedBy} agencyName={agencyName} onSelect={onSelectTask} />}
      {parentDependency && parentDependency.id !== spawnedBy?.id && (
        <TaskChainRow label="Aguarda conclusão de" relatedTask={parentDependency} agencyName={agencyName} onSelect={onSelectTask} />
      )}

      {spawnedChildren.map((child) => (
        <TaskChainRow key={child.id} label="Agente criou" relatedTask={child} agencyName={agencyName} onSelect={onSelectTask} />
      ))}

      {uniqueDependencyChildren.map((child) => (
        <TaskChainRow key={child.id} label="Depende desta task" relatedTask={child} agencyName={agencyName} onSelect={onSelectTask} />
      ))}
    </div>
  );
}
