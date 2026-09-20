import type { LucideIcon } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { Reveal } from '@/client/lilka/components/motion';

export interface EmptyStateAction {
  label: string;
  variant?: 'primary' | 'secondary';
  onClick: () => void;
}

export interface EmptyStateProps {
  icon: LucideIcon | IconName;
  title: string;
  description?: string;
  tone?: 'neutral' | 'info' | 'warning' | 'error';
  density?: 'panel' | 'inline' | 'fill';
  role?: 'status' | 'note' | 'alert';
  actions?: EmptyStateAction[];
  /** Extra content rendered below actions. */
  children?: ReactNode;
}

const toneStyles: Record<NonNullable<EmptyStateProps['tone']>, { background: string; color: string; border: string }> = {
  neutral: {
    background: 'var(--lk-bg-2)',
    color: 'var(--lk-fg-3)',
    border: 'var(--lk-border)',
  },
  info: {
    background: 'var(--lk-info-soft)',
    color: 'var(--lk-info)',
    border: 'color-mix(in oklab, var(--lk-info) 26%, var(--lk-border))',
  },
  warning: {
    background: 'var(--lk-warn-soft)',
    color: 'var(--lk-warn)',
    border: 'color-mix(in oklab, var(--lk-warn) 30%, var(--lk-border))',
  },
  error: {
    background: 'var(--lk-err-soft)',
    color: 'var(--lk-err)',
    border: 'color-mix(in oklab, var(--lk-err) 30%, var(--lk-border))',
  },
};

const densityStyles: Record<NonNullable<EmptyStateProps['density']>, CSSProperties> = {
  panel: {
    padding: '36px 20px',
  },
  inline: {
    alignItems: 'flex-start',
    padding: 12,
    textAlign: 'left',
    border: '1px dashed var(--lk-border-strong)',
    borderRadius: 'var(--lk-r-sm)',
    background: 'var(--lk-bg-2)',
  },
  fill: {
    flex: 1,
    minHeight: 0,
    padding: '36px 20px',
  },
};

const baseContainerStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 12,
  textAlign: 'center',
  color: 'var(--lk-fg-3)',
  minWidth: 0,
};

const iconWrapperStyle: CSSProperties = {
  width: 42,
  height: 42,
  borderRadius: 12,
  display: 'grid',
  placeItems: 'center',
  background: 'var(--lk-accent-soft)',
  color: 'var(--lk-accent)',
  border: '1px solid color-mix(in oklab, var(--lk-accent) 24%, var(--lk-border))',
};

const titleStyle: CSSProperties = {
  fontSize: 14,
  fontWeight: 650,
  color: 'var(--lk-fg)',
  margin: 0,
};

const descStyle: CSSProperties = {
  fontSize: 13,
  lineHeight: 1.5,
  color: 'var(--lk-fg-2)',
  margin: 0,
  maxWidth: 360,
};

const actionsRowStyle: CSSProperties = {
  display: 'flex',
  gap: 8,
  flexWrap: 'wrap',
  justifyContent: 'center',
  marginTop: 4,
};

function renderIcon(icon: EmptyStateProps['icon']) {
  if (typeof icon === 'string') return <Icon name={icon} size="md" />;
  const IconComponent = icon;
  return <IconComponent size={28} strokeWidth={1.5} />;
}

export function EmptyState({ icon, title, description, tone = 'neutral', density = 'panel', role, actions, children }: EmptyStateProps) {
  const toneStyle = toneStyles[tone];
  const densityStyle = densityStyles[density];

  return (
    <Reveal as="div" style={{ ...baseContainerStyle, ...densityStyle }} role={role}>
      <div style={{ ...iconWrapperStyle, background: toneStyle.background, color: toneStyle.color, border: `1px solid ${toneStyle.border}` }}>
        {renderIcon(icon)}
      </div>
      <h3 style={titleStyle}>{title}</h3>
      {description ? <p style={descStyle}>{description}</p> : null}
      {actions && actions.length > 0 && (
        <div style={actionsRowStyle}>
          {actions.map((action) => (
            <Button
              key={action.label}
              variant={action.variant === 'primary' ? 'accent' : 'default'}
              size="sm"
              style={{ minHeight: 44 }}
              onClick={action.onClick}
            >
              {action.label}
            </Button>
          ))}
        </div>
      )}
      {children}
    </Reveal>
  );
}
