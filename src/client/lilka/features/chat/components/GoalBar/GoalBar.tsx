import { type CSSProperties, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

type GoalStatus = 'active' | 'paused' | 'blocked' | 'completed' | 'stopped';

const STATUS_STYLES: Record<GoalStatus, CSSProperties> = {
  active: { background: 'oklch(0.92 0.06 145)', color: 'oklch(0.35 0.1 145)' },
  paused: { background: 'oklch(0.92 0.08 85)', color: 'oklch(0.4 0.12 85)' },
  blocked: { background: 'oklch(0.92 0.06 25)', color: 'oklch(0.4 0.12 25)' },
  completed: { background: 'oklch(0.92 0.06 145)', color: 'oklch(0.35 0.1 145)' },
  stopped: { background: 'var(--lk-bg-2)', color: 'var(--lk-fg-3)' },
};

const STATUS_LABELS: Record<GoalStatus, string> = {
  active: uiText('goal.status.active'),
  paused: uiText('goal.status.paused'),
  blocked: uiText('goal.status.blocked'),
  completed: uiText('goal.status.completed'),
  stopped: uiText('goal.status.stopped'),
};

const barStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '6px 16px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  flexShrink: 0,
  flexWrap: 'wrap',
};
const statusBadgeStyle: CSSProperties = {
  fontSize: 11,
  fontWeight: 650,
  padding: '2px 8px',
  borderRadius: 999,
  border: '1px solid var(--lk-border)',
};
const objectiveStyle: CSSProperties = {
  flex: '1 1 220px',
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  fontSize: 12,
  color: 'var(--lk-fg-2)',
};
const metaStyle: CSSProperties = { fontSize: 11, color: 'var(--lk-fg-3)', whiteSpace: 'nowrap' };
const actionsStyle: CSSProperties = { marginLeft: 'auto', display: 'flex', gap: 6, alignItems: 'center' };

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
      <div style={barStyle} role="status" aria-label={uiText('goal.bar.aria')}>
        <span style={{ ...statusBadgeStyle, ...(STATUS_STYLES[status] ?? {}) }}>
          {isGenerating && status === 'active' ? '● ' : ''}
          {STATUS_LABELS[status] ?? status}
        </span>
        <span style={objectiveStyle} title={goal.objective}>
          {goal.objective}
        </span>
        <span style={metaStyle}>{uiText('goal.turns', { value0: String(goal.turns) })}</span>
        {goal.pauseReason && <span style={metaStyle}>· {goal.pauseReason}</span>}
        {update.isError && <span style={{ ...metaStyle, color: 'var(--lk-err, #b42318)' }}>{update.error.message}</span>}
        <div style={actionsStyle}>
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
