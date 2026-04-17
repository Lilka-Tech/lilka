import type React from 'react';
import { Badge } from '@/client/lilka/components/ui/badge';
import { Button } from '@/client/lilka/components/ui/button';
import { cn } from '@/client/lilka/lib/utils';
import type { TaskWithPosition } from '@client/lilka/features/cowork/hooks/useKanbanTasks';

interface TaskCardProps {
  data: TaskWithPosition;
  onClick: () => void;
  onRetry?: () => void;
}

const STATUS_BADGE: Record<TaskWithPosition['displayStatus'], { variant: 'outline' | 'primary' | 'secondary' | 'error'; label: string }> = {
  pending: { variant: 'outline', label: 'Pendente' },
  running: { variant: 'secondary', label: 'Executando' },
  completed: { variant: 'primary', label: 'Concluído' },
  failed: { variant: 'error', label: 'Falhou' },
  waiting: { variant: 'outline', label: 'Aguardando' },
};

const STATUS_BORDER: Record<TaskWithPosition['displayStatus'], string> = {
  pending: 'border-l-[3px] border-l-[var(--on-surface-variant)] border-transparent',
  running: 'border-l-[3px] border-l-[var(--warning)] border-transparent animate-task-pulse motion-reduce:animate-none',
  completed: 'border-l-[3px] border-l-[var(--success)] border-transparent',
  failed: 'border-l-[3px] border-l-[var(--error)] border-[color-mix(in_srgb,var(--error)_20%,transparent)]',
  waiting: 'border-l-[3px] border-l-[var(--on-surface-variant)] border-transparent opacity-70',
};

export const TaskCard: React.FC<TaskCardProps> = ({ data, onClick, onRetry }) => {
  const { task, displayStatus, dependencyInfo } = data;
  const badge = STATUS_BADGE[displayStatus];

  return (
    // biome-ignore lint/a11y/useSemanticElements: <button> cannot nest the Retry <Button>; role="button" keeps semantics
    <div
      role="button"
      tabIndex={0}
      className={cn(
        'cursor-pointer animate-task-card-enter rounded-md bg-[hsl(var(--surface-container))] p-[var(--spacing-3)] transition-all hover:bg-[hsl(var(--surface-container-high))] hover:shadow-[0_4px_12px_rgba(0,0,0,0.2)]',
        STATUS_BORDER[displayStatus],
      )}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
    >
      <div className="mb-[var(--spacing-1)] flex items-center justify-between">
        <span className="text-xs text-[var(--on-surface-variant)]">#{task.id.slice(0, 8)}</span>
        <Badge label={badge.label} variant={badge.variant} size="sm" />
      </div>

      <div className="line-clamp-2 overflow-hidden whitespace-pre-wrap text-sm text-[var(--on-surface)]">{task.input}</div>

      {(dependencyInfo || displayStatus === 'failed') && (
        <div className="mt-[var(--spacing-2)] flex items-center justify-between gap-[var(--spacing-2)]">
          {dependencyInfo && (
            <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-xs text-[var(--on-surface-variant)]">{dependencyInfo}</span>
          )}
          {displayStatus === 'failed' && onRetry && (
            <Button
              variant="edit"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                onRetry();
              }}
            >
              Retry
            </Button>
          )}
        </div>
      )}
    </div>
  );
};
