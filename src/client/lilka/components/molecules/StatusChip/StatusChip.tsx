export type StatusKind = 'done' | 'running' | 'queued' | 'error' | 'skipped';

export interface StatusChipProps {
  status: StatusKind;
}

interface StatusMeta {
  chip: '' | 'lk-ok' | 'lk-run' | 'lk-err';
  dot: 'lk-ok' | 'lk-run' | 'lk-idle' | 'lk-err';
  label: string;
}

const STATUS_MAP: Record<StatusKind, StatusMeta> = {
  done: { chip: 'lk-ok', dot: 'lk-ok', label: 'done' },
  running: { chip: 'lk-run', dot: 'lk-run', label: 'running' },
  queued: { chip: '', dot: 'lk-idle', label: 'queued' },
  error: { chip: 'lk-err', dot: 'lk-err', label: 'erro' },
  skipped: { chip: '', dot: 'lk-idle', label: 'skipped' },
};

// TODO(FE-A): swap raw `lk-chip` / `lk-dot` classes for the React `Chip` and
// `Dot` atoms once `@/client/lilka/components/atoms` is published.

/**
 * StatusChip — status pill with leading dot.
 * Mirrors mock `StatusChip` (execution.jsx:3-12).
 */
export function StatusChip({ status }: StatusChipProps) {
  const m = STATUS_MAP[status];
  const chipClass = m.chip ? `lk-chip ${m.chip}` : 'lk-chip';
  return (
    <span className={chipClass}>
      <span className={`lk-dot ${m.dot}`} />
      {m.label}
    </span>
  );
}
