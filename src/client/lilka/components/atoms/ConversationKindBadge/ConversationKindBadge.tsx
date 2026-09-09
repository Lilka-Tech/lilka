import type { CSSProperties } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { cn } from '@/client/lilka/lib/utils';
import { Icon } from '../Icon';

export type ConversationKind = 'agent' | 'agency';

export interface ConversationKindBadgeProps {
  kind: ConversationKind;
  className?: string;
  style?: CSSProperties;
}

const KIND_CONFIG = {
  agent: {
    icon: 'Agents',
    label: uiText('components.agent.354b2d'),
    bg: 'var(--lk-accent-soft)',
    fg: 'var(--lk-accent)',
    border: 'var(--lk-accent-ring)',
  },
  agency: {
    icon: 'Agency',
    label: uiText('components.agency.0a20ba'),
    bg: 'var(--lk-info-soft)',
    fg: 'var(--lk-info)',
    border: 'var(--lk-info)',
  },
} as const;

const KIND_LABEL_BY_KIND: Record<ConversationKind, string> = {
  agent: uiText('components.agent.conversation.1cb8a9'),
  agency: uiText('components.agency.conversation.8def37'),
};

/**
 * ConversationKindBadge — small visual indicator that distinguishes
 * agent conversations from agency conversations. Renders a tinted icon
 * badge using the same colour palette as `EntityIdentityBadge`.
 */
export function ConversationKindBadge({ kind, className, style }: ConversationKindBadgeProps) {
  const config = KIND_CONFIG[kind];
  const label = KIND_LABEL_BY_KIND[kind];

  return (
    <span
      role="img"
      aria-label={label}
      title={config.label}
      className={cn('lk-conv-kind-badge', className)}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: 18,
        height: 18,
        minWidth: 18,
        minHeight: 18,
        borderRadius: 4,
        background: config.bg,
        color: config.fg,
        border: `1px solid ${config.border}`,
        flexShrink: 0,
        overflow: 'hidden',
        userSelect: 'none',
        ...style,
      }}
    >
      <Icon aria-hidden="true" name={config.icon} size="sm" style={{ width: 12, height: 12 }} />
    </span>
  );
}
