import { type CSSProperties, useCallback } from 'react';
import { Dot, type DotStatus } from '@/client/lilka/components/atoms/Dot';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { ProviderIcon } from './ProviderIcon';

export type ConnectorStatus = 'connected' | 'expired' | 'error' | 'disconnected';

export interface ConnectorCardProps {
  id: string;
  providerSlug: string;
  displayName: string;
  status: ConnectorStatus;
  accountLabel?: string;
  toolCount: number;
  createdAt: string;
  onTest: (id: string) => void;
  onDisconnect: (id: string) => void;
}

const STATUS_DOT: Record<ConnectorStatus, DotStatus> = {
  connected: 'ok',
  expired: 'run',
  error: 'err',
  disconnected: 'idle',
};

const STATUS_LABEL: Record<ConnectorStatus, string> = {
  connected: uiText('components.connected.ef40db'),
  expired: uiText('components.expired.dac357'),
  error: uiText('connectors.error.8dba36'),
  disconnected: uiText('components.disconnected.c688ba'),
};

function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(ms / 60_000);
  if (mins < 1) return uiText('components.now.39a44d');
  if (mins < 60) return `${mins}min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `${days}d`;
}

/* ── Styles ──────────────────────────────────────────────────── */

const cardStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  padding: 16,
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-lg)',
};

const infoStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
};

const nameRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  fontSize: 13,
  fontWeight: 500,
  color: 'var(--lk-fg)',
  lineHeight: 1.3,
};

const metaRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  lineHeight: 1.3,
};

const actionsStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  flexShrink: 0,
};

const btnStyle: CSSProperties = {
  height: 24,
  padding: '0 8px',
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  fontSize: 11,
  fontFamily: 'var(--lk-ff)',
  fontWeight: 500,
  color: 'var(--lk-fg-2)',
  background: 'transparent',
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-sm)',
  cursor: 'pointer',
};

const btnDangerStyle: CSSProperties = {
  ...btnStyle,
  color: 'var(--lk-err)',
  borderColor: 'transparent',
};

export function ConnectorCard({ id, providerSlug, displayName, status, accountLabel, toolCount, createdAt, onTest, onDisconnect }: ConnectorCardProps) {
  const handleTest = useCallback(() => onTest(id), [id, onTest]);
  const handleDisconnect = useCallback(() => onDisconnect(id), [id, onDisconnect]);

  return (
    <div style={cardStyle}>
      <ProviderIcon slug={providerSlug} size="lg" />

      <div style={infoStyle}>
        <div style={nameRowStyle}>
          <Dot status={STATUS_DOT[status]} ariaLabel={STATUS_LABEL[status]} />
          <span>{displayName}</span>
        </div>
        <div style={metaRowStyle}>
          {accountLabel && <span>{accountLabel}</span>}
          <span>{toolCount} tools</span>
          <span>{timeAgo(createdAt)}</span>
        </div>
      </div>

      <div style={actionsStyle}>
        <button type="button" style={btnStyle} onClick={handleTest} aria-label={uiText('connectors.test.d82ac3', { value0: displayName })}>
          <Icon name="Refresh" size="sm" />

          {uiText('components.test.25b9d5')}
        </button>
        <button type="button" style={btnDangerStyle} onClick={handleDisconnect} aria-label={uiText('connectors.disconnect.68bfd8', { value0: displayName })}>
          <Icon name="Trash" size="sm" />
        </button>
      </div>
    </div>
  );
}
