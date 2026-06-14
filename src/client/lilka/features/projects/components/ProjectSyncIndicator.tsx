import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { ProjectSyncStatus } from '@/server/shared/enums/project/project-sync-status.enum';
import { useProjectSync } from '../sync/useProjectSync';

const wrapStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 8,
  minWidth: 0,
};

const badgeStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  padding: '4px 10px',
  borderRadius: 999,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  fontSize: 11.5,
  fontWeight: 600,
  color: 'var(--lk-fg-2)',
  minWidth: 0,
};

function formatSyncTime(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(date);
}

export interface ProjectSyncIndicatorProps {
  projectId: string;
}

export function ProjectSyncIndicator({ projectId }: ProjectSyncIndicatorProps) {
  const { syncState, phase, isDirty, isSyncing, hasConflict, lastError, lastSyncedAt, push, pull } = useProjectSync(projectId, {
    pullOnMount: false,
  });

  if (!syncState?.syncEnabled || !syncState.remoteId) {
    return (
      <div style={wrapStyle} aria-label="Projeto local">
        <span style={badgeStyle}>
          <Icon name="FolderOpen" size="sm" />
          Local
        </span>
      </div>
    );
  }

  const syncedLabel = formatSyncTime(lastSyncedAt);
  let label = 'Sincronizado';
  let icon: 'Refresh' | 'Web' | 'Flag' | 'Check' = 'Web';
  let tone: 'default' | 'error' | 'warning' = 'default';

  if (hasConflict) {
    label = 'Conflito';
    icon = 'Flag';
    tone = 'warning';
  } else if (phase === 'pushing') {
    label = 'Enviando';
    icon = 'Refresh';
  } else if (phase === 'pulling' || isSyncing || syncState.lastSyncStatus === ProjectSyncStatus.SYNCING) {
    label = 'Sincronizando';
    icon = 'Refresh';
  } else if (isDirty) {
    label = 'Alterações pendentes';
    icon = 'Web';
    tone = 'warning';
  } else if (syncState.lastSyncStatus === ProjectSyncStatus.ERROR || lastError) {
    label = 'Erro de sync';
    icon = 'Flag';
    tone = 'error';
  } else if (syncState.lastSyncStatus === ProjectSyncStatus.SUCCESS) {
    label = syncedLabel ? `Sincronizado ${syncedLabel}` : 'Sincronizado';
    icon = 'Check';
  }

  return (
    <div style={wrapStyle} aria-live="polite">
      <span
        style={{
          ...badgeStyle,
          ...(tone === 'error' ? { color: 'var(--lk-danger)', borderColor: 'color-mix(in oklab, var(--lk-danger) 35%, var(--lk-border))' } : {}),
          ...(tone === 'warning' ? { color: 'var(--lk-warn)', borderColor: 'color-mix(in oklab, var(--lk-warn) 35%, var(--lk-border))' } : {}),
        }}
      >
        <Icon name={icon} size="sm" />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 180 }}>{label}</span>
      </span>
      <Button variant="ghost" size="sm" onClick={() => void pull()} aria-label="Buscar alterações remotas">
        <Icon name="Refresh" size="sm" />
      </Button>
      {(isDirty || hasConflict) && (
        <Button size="sm" onClick={() => void push()} aria-label="Enviar alterações">
          Enviar
        </Button>
      )}
      {lastError ? (
        <InlineStatus compact tone="error" role="alert">
          {lastError}
        </InlineStatus>
      ) : null}
    </div>
  );
}
