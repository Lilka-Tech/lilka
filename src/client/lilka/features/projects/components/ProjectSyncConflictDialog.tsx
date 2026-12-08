import type { CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import type { SnapshotSectionConflict } from '../sync/mergeProjectSnapshots';

const conflictRowStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  padding: 12,
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  background: 'var(--lk-bg-2)',
};

const choiceStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  fontSize: 12,
};

function formatConflictValue(value: unknown): string {
  if (value == null) return '—';
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value && 'name' in value) {
    return String((value as { name: string }).name);
  }
  return JSON.stringify(value, null, 2);
}

export interface ProjectSyncConflictDialogProps {
  isOpen: boolean;
  conflicts: SnapshotSectionConflict[];
  isPending?: boolean;
  errorMessage?: string | null;
  onConfirm: (resolutions: Record<string, 'local' | 'remote'>) => void;
  onCancel: () => void;
}

export function ProjectSyncConflictDialog({ isOpen, conflicts, isPending = false, errorMessage = null, onConfirm, onCancel }: ProjectSyncConflictDialogProps) {
  const [resolutions, setResolutions] = useState<Record<string, 'local' | 'remote'>>({});

  const defaults = useMemo(() => {
    const next: Record<string, 'local' | 'remote'> = {};
    for (const conflict of conflicts) {
      next[conflict.key] = 'remote';
    }
    return next;
  }, [conflicts]);

  useEffect(() => {
    if (!isOpen) return;
    setResolutions(defaults);
  }, [defaults, isOpen]);

  const allResolved = conflicts.every((conflict) => resolutions[conflict.key]);

  return (
    <Dialog
      open={isOpen && conflicts.length > 0}
      onClose={onCancel}
      pending={isPending}
      width={560}
      title={uiText('projects.sync.conflicts.28eb37')}
      description={uiText('projects.your.team.changed.the.same.project.while.you.were.4adc5a')}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={isPending}>
            {uiText('components.cancel.c111e0')}
          </Button>
          <Button size="sm" disabled={!allResolved || isPending} onClick={() => onConfirm(resolutions)}>
            {isPending ? uiText('components.applying.4a4306') : uiText('components.apply.and.sync.70e746')}
          </Button>
        </>
      }
    >
      <Stack gap={10}>
        {conflicts.map((conflict) => (
          <div key={conflict.key} style={conflictRowStyle}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>{conflict.label}</div>
            <label style={choiceStyle}>
              <span>
                <input
                  type="radio"
                  name={conflict.key}
                  checked={resolutions[conflict.key] === 'local'}
                  onChange={() => setResolutions((prev) => ({ ...prev, [conflict.key]: 'local' }))}
                  disabled={isPending}
                />{' '}
                {uiText('components.keep.local.61bf63')}
              </span>
              <Text as="span" tone="muted" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                {formatConflictValue(conflict.localValue)}
              </Text>
            </label>
            <label style={choiceStyle}>
              <span>
                <input
                  type="radio"
                  name={conflict.key}
                  checked={resolutions[conflict.key] === 'remote'}
                  onChange={() => setResolutions((prev) => ({ ...prev, [conflict.key]: 'remote' }))}
                  disabled={isPending}
                />{' '}
                {uiText('components.keep.remote.502af7')}
              </span>
              <Text as="span" tone="muted" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                {formatConflictValue(conflict.remoteValue)}
              </Text>
            </label>
          </div>
        ))}
      </Stack>

      {errorMessage ? (
        <InlineStatus tone="error" compact role="alert" style={{ marginTop: 12 }}>
          {errorMessage}
        </InlineStatus>
      ) : null}
    </Dialog>
  );
}
