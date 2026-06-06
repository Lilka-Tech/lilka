import { Chip, Dot } from '@/client/lilka/components/atoms';

export type StatusKind = 'done' | 'running' | 'queued' | 'error' | 'skipped';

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
  done: { chip: 'lk-ok', dot: 'lk-ok', label: 'concluído', ariaLabel: 'Status: concluído' },
  running: { chip: 'lk-run', dot: 'lk-run', label: 'em execução', ariaLabel: 'Status: em execução' },
  queued: { chip: '', dot: 'lk-idle', label: 'aguardando', ariaLabel: 'Status: aguardando início' },
  error: { chip: 'lk-err', dot: 'lk-err', label: 'com erro', ariaLabel: 'Status: com erro' },
  skipped: { chip: '', dot: 'lk-idle', label: 'ignorado', ariaLabel: 'Status: ignorado' },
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
