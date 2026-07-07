import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { trpc } from '@/client/lilka/service';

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

const STATUS_STYLES: Record<string, CSSProperties> = {
  active: { background: 'oklch(0.92 0.06 145)', color: 'oklch(0.35 0.1 145)' },
  paused: { background: 'oklch(0.92 0.08 85)', color: 'oklch(0.4 0.12 85)' },
  completed: { background: 'oklch(0.92 0.06 145)', color: 'oklch(0.35 0.1 145)' },
  failed: { background: 'oklch(0.92 0.06 25)', color: 'oklch(0.4 0.12 25)' },
  blocked: { background: 'oklch(0.92 0.08 85)', color: 'oklch(0.4 0.12 85)' },
  cancelled: { background: 'var(--lk-bg-2)', color: 'var(--lk-fg-3)' },
};

const STATUS_LABELS: Record<string, string> = {
  active: 'Ativa',
  paused: 'Pausada',
  completed: 'Concluída',
  failed: 'Falhou',
  blocked: 'Bloqueada',
  cancelled: 'Cancelada',
};

export interface GoalControlBarProps {
  goalId: string;
  status: string;
  iterationCount: number;
  maxIterations: number;
  onToastSuccess: (msg: string) => void;
  onToastError: (msg: string) => void;
}

export function GoalControlBar({ goalId, status, iterationCount, maxIterations, onToastSuccess, onToastError }: GoalControlBarProps) {
  const utils = trpc.useUtils();
  const changeStatus = trpc.goalRouter.changeGoalStatus.useMutation({
    onSuccess: () => {
      utils.goalRouter.queryGoals.invalidate();
    },
  });

  const setStatus = (nextStatus: 'active' | 'paused' | 'completed' | 'cancelled') => {
    changeStatus.mutate(
      { id: goalId, status: nextStatus },
      {
        onSuccess: () => onToastSuccess(`Meta ${STATUS_LABELS[nextStatus]?.toLowerCase() ?? nextStatus}`),
        onError: (err) => onToastError(err.message ?? 'Erro ao alterar status da meta'),
      },
    );
  };

  const isPending = changeStatus.isPending;

  return (
    <div style={barStyle}>
      <span style={{ ...statusBadgeStyle, ...(STATUS_STYLES[status] ?? {}) }}>{STATUS_LABELS[status] ?? status}</span>
      <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>
        {iterationCount}/{maxIterations} loops
      </span>
      <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
        {status === 'active' && (
          <Button size="sm" onClick={() => setStatus('paused')} disabled={isPending}>
            <Icon name="Stop" size="sm" />
            Pausar
          </Button>
        )}
        {(status === 'paused' || status === 'blocked' || status === 'failed') && (
          <Button size="sm" onClick={() => setStatus('active')} disabled={isPending}>
            <Icon name="Play" size="sm" />
            Retomar
          </Button>
        )}
        {(status === 'active' || status === 'paused' || status === 'blocked') && (
          <Button size="sm" onClick={() => setStatus('completed')} disabled={isPending}>
            <Icon name="Check" size="sm" />
            Concluir
          </Button>
        )}
        {(status === 'active' || status === 'paused') && (
          <Button size="sm" onClick={() => setStatus('cancelled')} disabled={isPending}>
            Cancelar
          </Button>
        )}
      </div>
    </div>
  );
}
