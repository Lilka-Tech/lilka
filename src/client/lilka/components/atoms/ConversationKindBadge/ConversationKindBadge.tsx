import type { CSSProperties } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { cn } from '@/client/lilka/lib/utils';
import { Icon } from '../Icon';
import styles from './ConversationKindBadge.module.css';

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
      className={cn('lk-conv-kind-badge', styles.badge, className)}
      style={{
        background: config.bg,
        color: config.fg,
        border: `1px solid ${config.border}`,
        ...style,
      }}
    >
      <Icon aria-hidden="true" name={config.icon} size="sm" className={styles.icon} />
    </span>
  );
}
