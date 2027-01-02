import type { CSSProperties, ReactNode } from 'react';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './pageHeader.module.css';

/**
 * Shared page chrome for ContentShell, HarnessContentShell and
 * ResourceEditorShell. One header metric across every surface:
 * 11px breadcrumb, 14/600 title, 12px description, 10/16/8 padding.
 */

export const pageBreadcrumbStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  padding: '4px 16px',
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  flexShrink: 0,
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  minWidth: 0,
  overflow: 'hidden',
};

const breadcrumbCurrentStyle: CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

export const pageHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  justifyContent: 'space-between',
  gap: 16,
  padding: '10px 16px 8px',
  flexShrink: 0,
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  minWidth: 0,
};

export const pageHeaderLeftStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
  minWidth: 0,
  flex: 1,
};

export const pageTitleRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  minWidth: 0,
};

export const pageTitleStyle: CSSProperties = {
  margin: 0,
  fontFamily: 'var(--lk-ff-display)',
  letterSpacing: '0.015em',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

export const pageDescriptionStyle: CSSProperties = {
  margin: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

export const pageHeaderActionsStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flexShrink: 0,
};

export function PageBreadcrumbs({ segments, style }: { segments: ReactNode[]; style?: CSSProperties }) {
  return (
    <nav aria-label={uiText('components.breadcrumb.label')} style={style ? { ...pageBreadcrumbStyle, ...style } : pageBreadcrumbStyle}>
      {segments.map((segment, index) => (
        // Breadcrumb segments may repeat; the position is the identity.
        // biome-ignore lint/suspicious/noArrayIndexKey: position is the identity
        <span key={index} className={styles.breadcrumbSegment}>
          {index > 0 ? <span className={styles.breadcrumbSep}>›</span> : null}
          <Text as="span" tone="secondary" weight={600} style={index === segments.length - 1 ? breadcrumbCurrentStyle : undefined}>
            {segment}
          </Text>
        </span>
      ))}
    </nav>
  );
}

export interface PageHeaderProps {
  icon?: IconName;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** Rendered above the title row (e.g. an inline breadcrumb). */
  beforeTitle?: ReactNode;
  /** Extra content below the description (section picker, badges, …). */
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

export function PageHeader({ icon, title, description, actions, beforeTitle, children, className, style }: PageHeaderProps) {
  return (
    <header style={style ? { ...pageHeaderStyle, ...style } : pageHeaderStyle} className={className}>
      <div style={pageHeaderLeftStyle}>
        {beforeTitle}
        <div style={pageTitleRowStyle}>
          {icon ? <Icon name={icon} size="md" className={styles.headerIcon} aria-hidden="true" /> : null}
          <Text as="h1" size={16} weight={600} tone="default" leading={1.3} style={pageTitleStyle}>
            {title}
          </Text>
        </div>
        {description ? (
          <Text as="p" size={12} tone="muted" leading={1.4} style={pageDescriptionStyle}>
            {description}
          </Text>
        ) : null}
        {children}
      </div>
      {actions ? <div style={pageHeaderActionsStyle}>{actions}</div> : null}
    </header>
  );
}
