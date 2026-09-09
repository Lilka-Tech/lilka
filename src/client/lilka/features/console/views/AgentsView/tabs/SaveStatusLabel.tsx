import { useEffect, useState } from 'react';
import type { AgentSaveStatus } from '@/client/lilka/hooks';
import { t as uiText } from '@/client/lilka/i18n';

export interface SaveStatusLabelProps {
  status: AgentSaveStatus;
  error: string | null;
  lastSavedAt: number | null;
}

function formatRelative(ms: number, now: number): string {
  const diff = Math.max(0, Math.floor((now - ms) / 1000));
  if (diff < 5) return uiText('components.now.39a44d');
  if (diff < 60) return uiText('console.s.ago.fe43bf', { value0: diff });
  const mins = Math.floor(diff / 60);
  if (mins < 60) return uiText('console.min.ago.974a08', { value0: mins });
  return uiText('components.a.while.ago.739344');
}

/**
 * Compact status chip for agent-config cards: "salvo • agora", "salvando…",
 * "erro". Polls every 20s to keep the relative-time label fresh.
 */
export function SaveStatusLabel({ status, error, lastSavedAt }: SaveStatusLabelProps) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (status !== 'saved' || lastSavedAt == null) return;
    const interval = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(interval);
  }, [status, lastSavedAt]);

  if (status === 'dirty') {
    return <span style={{ fontSize: 11, color: 'var(--lk-warn)' }}>{uiText('console.pending.changes.81e965')}</span>;
  }
  if (status === 'saving') {
    return <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>{uiText('components.saving.42716f')}</span>;
  }
  if (status === 'error') {
    return (
      <span style={{ fontSize: 11, color: 'var(--lk-err)' }} title={error ?? ''}>
        {uiText('console.save.failed.590eed')}
      </span>
    );
  }
  if (status === 'saved' && lastSavedAt != null) {
    return (
      <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>
        {uiText('components.saved.4c6326')} {formatRelative(lastSavedAt, now)}
      </span>
    );
  }
  return null;
}
