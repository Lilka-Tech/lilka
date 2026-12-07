import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import styles from './GoalBar.module.css';

type GoalStatus = 'active' | 'paused' | 'blocked' | 'completed' | 'stopped';

const STATUS_CLASS: Record<GoalStatus, string> = {
  active: styles.statusActive,
  paused: styles.statusPaused,
  blocked: styles.statusBlocked,
  completed: styles.statusCompleted,
  stopped: styles.statusStopped,
};

const STATUS_LABELS: Record<GoalStatus, string> = {
  active: uiText('goal.status.active'),
  paused: uiText('goal.status.paused'),
  blocked: uiText('goal.status.blocked'),
  completed: uiText('goal.status.completed'),
  stopped: uiText('goal.status.stopped'),
};

export interface GoalBarProps {
  conversationId: string;
  isGenerating?: boolean;
}

export function GoalBar({ conversationId, isGenerating = false }: GoalBarProps) {
  const utils = trpc.useUtils();
  const goalQuery = trpc.goalRouter.queryGoal.useQuery({ conversationId }, { staleTime: 5_000, retry: false });
  const update = trpc.goalRouter.updateGoalStatus.useMutation({
    onSuccess: () => void utils.goalRouter.queryGoal.invalidate({ conversationId }),
  });
  const clear = trpc.goalRouter.clearGoal.useMutation({
    onSuccess: () => void utils.goalRouter.queryGoal.invalidate({ conversationId }),
  });
  const goal = goalQuery.data;
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  if (!goal) return null;
  const status = goal.status as GoalStatus;
  const pending = update.isPending || clear.isPending;

  const setStatus = (next: GoalStatus) => update.mutate({ conversationId, status: next });
  const clearGoal = () => setClearConfirmOpen(true);

  return (
    <>
      <div className={styles.bar} role="status" aria-label={uiText('goal.bar.aria')}>
        <span className={`${styles.statusBadge} ${STATUS_CLASS[status] ?? ''}`}>
          {isGenerating && status === 'active' ? '● ' : ''}
          {STATUS_LABELS[status] ?? status}
        </span>
        <span className={styles.objective} title={goal.objective}>
          {goal.objective}
        </span>
        <span className={styles.meta}>{uiText('goal.turns', { value0: String(goal.turns) })}</span>
        {goal.pauseReason && <span className={styles.meta}>· {goal.pauseReason}</span>}
        {update.isError && <span className={`${styles.meta} ${styles.errorMeta}`}>{update.error.message}</span>}
        <div className={styles.actions}>
          {(status === 'active' || status === 'paused' || status === 'blocked') && (
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => setStatus(status === 'active' ? 'paused' : 'active')}>
              {status === 'active' ? uiText('goal.action.pause') : uiText('goal.action.resume')}
            </Button>
          )}
          {status !== 'completed' && status !== 'stopped' && (
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => setStatus('completed')}>
              {uiText('goal.action.complete')}
            </Button>
          )}
          {status !== 'stopped' && (
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => setStatus('stopped')}>
              {uiText('goal.action.stop')}
            </Button>
          )}
          <Button size="sm" variant="ghost" disabled={pending} onClick={clearGoal}>
            {uiText('goal.action.clear')}
          </Button>
        </div>
      </div>
      <ConfirmDialog
        isOpen={clearConfirmOpen}
        title={uiText('goal.action.clear')}
        message={uiText('goal.clear.confirm')}
        confirmLabel={uiText('common.remove')}
        isPending={clear.isPending}
        onCancel={() => setClearConfirmOpen(false)}
        onConfirm={() => {
          setClearConfirmOpen(false);
          clear.mutate({ conversationId });
        }}
      />
    </>
  );
}
