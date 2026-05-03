import type { CSSProperties } from 'react';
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
    label: 'Agente',
    bg: 'oklch(0.9 0.08 285)',
    fg: 'oklch(0.38 0.14 285)',
    border: 'oklch(0.78 0.1 285)',
  },
  agency: {
    icon: 'Agency',
    label: 'Agência',
    bg: 'oklch(0.9 0.08 185)',
    fg: 'oklch(0.36 0.12 185)',
    border: 'oklch(0.78 0.1 185)',
  },
} as const;

/**
 * ConversationKindBadge — small visual indicator that distinguishes
 * agent conversations from agency conversations. Renders a tinted icon
 * badge using the same colour palette as `EntityIdentityBadge`.
 */
export function ConversationKindBadge({ kind, className, style }: ConversationKindBadgeProps) {
  const config = KIND_CONFIG[kind];

  return (
    <span
      role="img"
      aria-label={config.label}
      className={cn('lk-conv-kind-badge', className)}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: 18,
        height: 18,
        borderRadius: 4,
        background: config.bg,
        color: config.fg,
        border: `1px solid ${config.border}`,
        flexShrink: 0,
        ...style,
      }}
    >
      <Icon name={config.icon} size="sm" style={{ width: 12, height: 12 }} />
    </span>
  );
}
