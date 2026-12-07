import type { CSSProperties, ReactNode } from 'react';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';

export type InlineStatusTone = 'info' | 'success' | 'warning' | 'error';

export interface InlineStatusProps {
  tone?: InlineStatusTone;
  title?: ReactNode;
  children: ReactNode;
  icon?: IconName;
  role?: 'status' | 'alert' | 'note';
  compact?: boolean;
  className?: string;
  style?: CSSProperties;
}

const toneConfig: Record<InlineStatusTone, { icon: IconName; fg: string; bg: string; border: string }> = {
  info: {
    icon: 'Prompt',
    fg: 'var(--lk-info)',
    bg: 'var(--lk-info-soft)',
    border: 'color-mix(in oklab, var(--lk-info) 28%, var(--lk-border))',
  },
  success: {
    icon: 'Check',
    fg: 'var(--lk-ok)',
    bg: 'var(--lk-ok-soft)',
    border: 'color-mix(in oklab, var(--lk-ok) 28%, var(--lk-border))',
  },
  warning: {
    icon: 'Flag',
    fg: 'var(--lk-warn)',
    bg: 'var(--lk-warn-soft)',
    border: 'color-mix(in oklab, var(--lk-warn) 32%, var(--lk-border))',
  },
  error: {
    icon: 'X',
    fg: 'var(--lk-err)',
    bg: 'var(--lk-err-soft)',
    border: 'color-mix(in oklab, var(--lk-err) 32%, var(--lk-border))',
  },
};

export function InlineStatus({ tone = 'info', title, children, icon, role, compact = false, className, style }: InlineStatusProps) {
  const config = toneConfig[tone];
  const statusRole = role ?? (tone === 'error' ? 'alert' : 'status');

  return (
    <div
      role={statusRole}
      aria-live={statusRole === 'alert' ? 'assertive' : 'polite'}
      className={className}
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: compact ? 6 : 8,
        padding: compact ? '7px 8px' : '10px 12px',
        border: `1px solid ${config.border}`,
        borderRadius: 'var(--lk-r-sm)',
        background: config.bg,
        color: config.fg,
        fontSize: 12,
        lineHeight: 1.45,
        overflowWrap: 'anywhere',
        minWidth: 0,
        ...style,
      }}
    >
      <Icon name={icon ?? config.icon} size="sm" style={{ flex: '0 0 auto', marginTop: 1 }} />
      <span style={{ minWidth: 0 }}>
        {title ? <strong style={{ display: 'block', color: config.fg }}>{title}</strong> : null}
        {children}
      </span>
    </div>
  );
}
