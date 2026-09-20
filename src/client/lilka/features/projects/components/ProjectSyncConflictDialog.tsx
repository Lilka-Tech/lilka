import type { CSSProperties } from 'react';
import { useEffect, useId, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import type { SnapshotSectionConflict } from '../sync/mergeProjectSnapshots';

const overlayStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 1200,
  display: 'grid',
  placeItems: 'center',
  padding: 16,
  background: 'oklch(0.2 0.01 300 / 0.45)',
};

const panelStyle: CSSProperties = {
  width: 'min(560px, calc(100vw - 32px))',
  maxHeight: 'calc(100dvh - 32px)',
  overflow: 'auto',
  borderRadius: 12,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-panel)',
  padding: 20,
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
};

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
  const titleId = useId();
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

  if (!isOpen || conflicts.length === 0) return null;

  const allResolved = conflicts.every((conflict) => resolutions[conflict.key]);

  return (
    <div style={overlayStyle} role="presentation">
      <section style={panelStyle} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
          <Icon name="Flag" size="sm" style={{ color: 'var(--lk-warn)', marginTop: 2 }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div id={titleId} style={{ fontSize: 15, fontWeight: 700, color: 'var(--lk-fg)' }}>
              {uiText('projects.sync.conflicts.28eb37')}
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--lk-fg-3)', marginTop: 4, lineHeight: 1.45 }}>
              {uiText('projects.your.team.changed.the.same.project.while.you.were.4adc5a')}
            </div>
          </div>
          <Button variant="ghost" size="sm" iconOnly aria-label={uiText('components.close.7b2006')} onClick={onCancel} disabled={isPending}>
            <Icon name="X" size="sm" />
          </Button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {conflicts.map((conflict) => (
            <div key={conflict.key} style={conflictRowStyle}>
              <div style={{ fontSize: 13, fontWeight: 650 }}>{conflict.label}</div>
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
                <span style={{ color: 'var(--lk-fg-3)', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{formatConflictValue(conflict.localValue)}</span>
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
                <span style={{ color: 'var(--lk-fg-3)', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{formatConflictValue(conflict.remoteValue)}</span>
              </label>
            </div>
          ))}
        </div>

        {errorMessage ? (
          <InlineStatus tone="error" compact role="alert">
            {errorMessage}
          </InlineStatus>
        ) : null}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={isPending}>
            {uiText('components.cancel.c111e0')}
          </Button>
          <Button size="sm" disabled={!allResolved || isPending} onClick={() => onConfirm(resolutions)}>
            {isPending ? uiText('components.applying.4a4306') : uiText('components.apply.and.sync.70e746')}
          </Button>
        </div>
      </section>
    </div>
  );
}
