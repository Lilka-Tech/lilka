import { useEffect, useState } from 'react';
import type { AgentSaveStatus } from '@/client/lilka/hooks';

export interface SaveStatusLabelProps {
  status: AgentSaveStatus;
  error: string | null;
  lastSavedAt: number | null;
}

function formatRelative(ms: number, now: number): string {
  const diff = Math.max(0, Math.floor((now - ms) / 1000));
  if (diff < 5) return 'agora';
  if (diff < 60) return `há ${diff}s`;
  const mins = Math.floor(diff / 60);
  if (mins < 60) return `há ${mins}min`;
  return 'faz tempo';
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
    return <span style={{ fontSize: 11, color: 'var(--lk-warn)' }}>alterações pendentes</span>;
  }
  if (status === 'saving') {
    return <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>salvando…</span>;
  }
  if (status === 'error') {
    return (
      <span style={{ fontSize: 11, color: 'var(--lk-err)' }} title={error ?? ''}>
        erro ao salvar
      </span>
    );
  }
  if (status === 'saved' && lastSavedAt != null) {
    return <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>salvo · {formatRelative(lastSavedAt, now)}</span>;
  }
  return null;
}
