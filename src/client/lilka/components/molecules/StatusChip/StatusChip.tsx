import { Chip, Dot } from '@/client/lilka/components/atoms';
import { t as uiText } from '@/client/lilka/i18n';

export type StatusKind = 'done' | 'running' | 'queued' | 'error' | 'skipped' | 'cancelled';

export interface StatusChipProps {
  status: StatusKind;
}

interface StatusMeta {
  chip: '' | 'lk-ok' | 'lk-run' | 'lk-err';
  dot: 'lk-ok' | 'lk-run' | 'lk-idle' | 'lk-err';
  label: string;
  ariaLabel: string;
}

const STATUS_MAP: Record<StatusKind, StatusMeta> = {
  done: { chip: 'lk-ok', dot: 'lk-ok', label: uiText('components.completed.d2390e'), ariaLabel: uiText('components.status.completed.8bf867') },
  running: { chip: 'lk-run', dot: 'lk-run', label: uiText('components.running.bb3647'), ariaLabel: uiText('components.status.running.ace231') },
  queued: { chip: '', dot: 'lk-idle', label: uiText('components.waiting.74ed7e'), ariaLabel: uiText('components.status.waiting.to.start.39eb3c') },
  error: { chip: 'lk-err', dot: 'lk-err', label: uiText('components.failed.b7f7d6'), ariaLabel: uiText('components.status.failed.a04ba3') },
  cancelled: { chip: '', dot: 'lk-idle', label: uiText('components.cancelled.519684'), ariaLabel: uiText('components.cancelled.519684') },
  skipped: { chip: '', dot: 'lk-idle', label: uiText('components.skipped.d7609b'), ariaLabel: uiText('components.status.ignored.d72c94') },
};

/**
 * StatusChip — status pill with leading dot.
 * Mirrors mock `StatusChip` (execution.jsx:3-12).
 */
export function StatusChip({ status }: StatusChipProps) {
  const m = STATUS_MAP[status];
  const chipTone = m.chip === 'lk-ok' ? 'ok' : m.chip === 'lk-run' ? 'run' : m.chip === 'lk-err' ? 'err' : 'default';
  const dotStatus = m.dot === 'lk-ok' ? 'ok' : m.dot === 'lk-run' ? 'run' : m.dot === 'lk-err' ? 'err' : m.dot === 'lk-idle' ? 'idle' : 'default';
  return (
    <Chip
      tone={chipTone}
      leftIcon={<Dot status={dotStatus} />}
      aria-label={m.ariaLabel}
      title={m.ariaLabel}
      style={{ maxWidth: '100%', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
    >
      {m.label}
    </Chip>
  );
}
