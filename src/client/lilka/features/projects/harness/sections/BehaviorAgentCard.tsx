import type { CSSProperties, ReactNode } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { t as uiText } from '@/client/lilka/i18n';

const cardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 12,
  background: 'var(--lk-panel)',
  overflow: 'hidden',
  boxShadow: '0 1px 0 rgba(255,255,255,0.03) inset',
};

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  gap: 14,
  padding: '16px 18px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'linear-gradient(180deg, color-mix(in oklab, var(--lk-bg-2) 88%, transparent), var(--lk-panel))',
};

const iconWrapStyle: CSSProperties = {
  width: 44,
  height: 44,
  borderRadius: 10,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
  background: 'color-mix(in oklab, var(--lk-accent) 16%, var(--lk-bg-2))',
  border: '1px solid color-mix(in oklab, var(--lk-accent) 28%, var(--lk-border))',
  color: 'var(--lk-accent)',
};

const bodyStyle: CSSProperties = {
  display: 'grid',
  gap: 16,
  padding: 18,
};

const footerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  padding: '12px 18px',
  borderTop: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
};

const titleRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flexWrap: 'wrap',
  minWidth: 0,
};

const titleStyle: CSSProperties = {
  fontSize: 14,
  fontWeight: 700,
  color: 'var(--lk-fg)',
  lineHeight: 1.3,
};

const badgeStyle: CSSProperties = {
  fontSize: 10,
  fontWeight: 700,
  letterSpacing: '0.04em',
  textTransform: 'uppercase',
  padding: '2px 7px',
  borderRadius: 999,
  background: 'color-mix(in oklab, var(--lk-fg-3) 14%, transparent)',
  color: 'var(--lk-fg-3)',
};

const descriptionStyle: CSSProperties = {
  margin: '4px 0 0',
  fontSize: 12,
  lineHeight: 1.5,
  color: 'var(--lk-fg-3)',
  maxWidth: '65ch',
};

const fieldGroupStyle: CSSProperties = {
  display: 'grid',
  gap: 6,
};

const fieldLabelStyle: CSSProperties = {
  fontSize: 12,
  fontWeight: 600,
  color: 'var(--lk-fg-2)',
};

const fieldHintStyle: CSSProperties = {
  fontSize: 11,
  lineHeight: 1.45,
  color: 'var(--lk-fg-3)',
};

type BehaviorAgentCardProps = {
  name: string;
  description: string;
  showEnable?: boolean;
  enabled?: boolean;
  onEnabledChange?: (enabled: boolean) => void;
  enableDisabled?: boolean;
  children: ReactNode;
  footer?: ReactNode;
};

export function BehaviorAgentCard({
  name,
  description,
  showEnable = false,
  enabled = false,
  onEnabledChange,
  enableDisabled = false,
  children,
  footer,
}: BehaviorAgentCardProps) {
  return (
    <article style={cardStyle}>
      <header style={headerStyle}>
        <div style={iconWrapStyle} aria-hidden="true">
          <Icon name="Agents" size="md" />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={titleRowStyle}>
            <h2 style={titleStyle}>{name}</h2>
            <span style={badgeStyle}>{uiText('components.system.c00416')}</span>
          </div>
          <p style={descriptionStyle}>{description}</p>
        </div>
        {showEnable ? (
          <Toggle
            on={enabled}
            disabled={enableDisabled}
            onChange={onEnabledChange}
            label={uiText('projects.enabled.in.this.project.fed7de')}
            ariaLabel={uiText('projects.enabled.in.this.project.fed7de')}
          />
        ) : null}
      </header>
      <div style={bodyStyle}>{children}</div>
      {footer ? <footer style={footerStyle}>{footer}</footer> : null}
    </article>
  );
}

export function BehaviorField({ label, hint, labelAction, children }: { label: string; hint?: string; labelAction?: ReactNode; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: groups the field's control(s); the label text describes them.
    <label style={fieldGroupStyle}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
        <span style={fieldLabelStyle}>{label}</span>
        {labelAction}
      </span>
      {children}
      {hint ? <span style={fieldHintStyle}>{hint}</span> : null}
    </label>
  );
}
