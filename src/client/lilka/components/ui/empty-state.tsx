import type { LucideIcon } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';

export interface EmptyStateAction {
  label: string;
  variant: 'primary' | 'secondary';
  onClick: () => void;
}

export interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  actions?: EmptyStateAction[];
  /** Extra content rendered below actions. */
  children?: ReactNode;
}

const containerStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 12,
  padding: '48px 24px',
  textAlign: 'center',
  color: 'var(--lk-fg-3)',
};

const iconWrapperStyle: CSSProperties = {
  width: 56,
  height: 56,
  borderRadius: 14,
  display: 'grid',
  placeItems: 'center',
  background: 'color-mix(in oklab, var(--lk-fg) 6%, transparent)',
  color: 'var(--lk-fg-3)',
  marginBottom: 4,
};

const titleStyle: CSSProperties = {
  fontSize: 15,
  fontWeight: 600,
  color: 'var(--lk-fg)',
  margin: 0,
};

const descStyle: CSSProperties = {
  fontSize: 13,
  lineHeight: 1.5,
  color: 'var(--lk-fg-3)',
  margin: 0,
  maxWidth: 360,
};

const actionsRowStyle: CSSProperties = {
  display: 'flex',
  gap: 8,
  marginTop: 8,
};

const buttonBaseStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 500,
  padding: '6px 12px',
  borderRadius: 6,
  cursor: 'pointer',
  transition: 'background 140ms ease, transform 80ms ease',
  border: 0,
};

const primaryButtonStyle: CSSProperties = {
  ...buttonBaseStyle,
  background: 'var(--lk-accent)',
  color: 'var(--lk-accent-fg, #fff)',
};

const secondaryButtonStyle: CSSProperties = {
  ...buttonBaseStyle,
  background: 'transparent',
  color: 'var(--lk-fg-2)',
  border: '1px solid var(--lk-border)',
};

export function EmptyState({ icon: IconComponent, title, description, actions, children }: EmptyStateProps) {
  return (
    <div style={containerStyle}>
      <div style={iconWrapperStyle}>
        <IconComponent size={28} strokeWidth={1.5} />
      </div>
      <h3 style={titleStyle}>{title}</h3>
      <p style={descStyle}>{description}</p>
      {actions && actions.length > 0 && (
        <div style={actionsRowStyle}>
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              onClick={action.onClick}
              style={action.variant === 'primary' ? primaryButtonStyle : secondaryButtonStyle}
            >
              {action.label}
            </button>
          ))}
        </div>
      )}
      {children}
    </div>
  );
}
