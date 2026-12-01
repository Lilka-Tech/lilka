import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { Reveal } from '@/client/lilka/components/motion';
import { cn } from '@/client/lilka/lib/utils';
import styles from './empty-state.module.css';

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
  className?: string;
}

const TONE_CLASS: Record<NonNullable<EmptyStateProps['tone']>, string> = {
  neutral: styles.toneNeutral,
  info: styles.toneInfo,
  warning: styles.toneWarning,
  error: styles.toneError,
};

const DENSITY_CLASS: Record<NonNullable<EmptyStateProps['density']>, string> = {
  panel: styles.densityPanel,
  inline: styles.densityInline,
  fill: styles.densityFill,
};

function renderIcon(icon: EmptyStateProps['icon'], compact: boolean) {
  if (typeof icon === 'string') return <Icon name={icon} size={compact ? 'sm' : 'md'} />;
  const IconComponent = icon;
  return <IconComponent size={compact ? 14 : 18} strokeWidth={1.75} />;
}

export function EmptyState({ icon, title, description, tone = 'neutral', density = 'panel', role, actions, children, className }: EmptyStateProps) {
  const isInline = density === 'inline';

  const iconNode = <div className={styles.iconBox}>{renderIcon(icon, isInline)}</div>;
  const textNode = (
    <div className={styles.textGroup}>
      <h3 className={styles.title}>{title}</h3>
      {description ? <p className={styles.description}>{description}</p> : null}
    </div>
  );
  const actionsNode =
    actions && actions.length > 0 ? (
      <div className={styles.actions}>
        {actions.map((action) => (
          <Button key={action.label} variant={action.variant === 'primary' ? 'primary' : 'default'} size="sm" onClick={action.onClick}>
            {action.label}
          </Button>
        ))}
      </div>
    ) : null;

  return (
    <Reveal as="div" className={cn(styles.root, DENSITY_CLASS[density], TONE_CLASS[tone], className)} role={role}>
      {isInline ? (
        <div className={styles.inlineBody}>
          {iconNode}
          {textNode}
        </div>
      ) : (
        <>
          {iconNode}
          {textNode}
        </>
      )}
      {actionsNode}
      {children ? <div className={styles.extra}>{children}</div> : null}
    </Reveal>
  );
}
