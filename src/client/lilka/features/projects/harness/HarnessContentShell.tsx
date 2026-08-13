import type { CSSProperties, ReactNode } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { HARNESS_CATEGORIES, type HarnessCategory, type HarnessSectionDef } from './harness.types';

const shellStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
  background: 'var(--lk-bg-2)',
};

const breadcrumbStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  padding: '8px 20px',
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  flexShrink: 0,
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
};

const breadcrumbSepStyle: CSSProperties = {
  opacity: 0.5,
};

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  justifyContent: 'space-between',
  gap: 16,
  padding: '16px 20px 12px',
  flexShrink: 0,
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
};

const headerLeftStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  minWidth: 0,
  flex: 1,
};

const headerNameStyle: CSSProperties = {
  fontSize: 16,
  fontWeight: 700,
  color: 'var(--lk-fg)',
  lineHeight: 1.3,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const headerDescStyle: CSSProperties = {
  fontSize: 12,
  color: 'var(--lk-fg-3)',
  lineHeight: 1.4,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  marginTop: 2,
};

const headerRightStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flexShrink: 0,
};

const contentStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  overflow: 'auto',
  padding: 20,
};

const contentFlushStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  overflow: 'hidden',
  display: 'flex',
  flexDirection: 'column',
};

const contentInnerStyle: CSSProperties = {
  width: '100%',
  maxWidth: 900,
  marginInline: 'auto',
  display: 'flex',
  flexDirection: 'column',
  gap: 20,
};

export interface HarnessContentShellProps {
  section: HarnessSectionDef;
  category: HarnessCategory;
  description?: string;
  headerActions?: ReactNode;
  flush?: boolean;
  children: ReactNode;
}

export function HarnessContentShell({ section, category, description, headerActions, flush, children }: HarnessContentShellProps) {
  const categoryConfig = HARNESS_CATEGORIES.find((c) => c.id === category);

  return (
    <div style={shellStyle}>
      {/* Breadcrumb */}
      <nav style={breadcrumbStyle} aria-label="Breadcrumb">
        <span>Harness</span>
        <span style={breadcrumbSepStyle}>›</span>
        <span>{categoryConfig?.label ?? category}</span>
        <span style={breadcrumbSepStyle}>›</span>
        <span style={{ color: 'var(--lk-fg-2)', fontWeight: 600 }}>{section.label}</span>
      </nav>

      {/* Header */}
      <header style={headerStyle}>
        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 }}>
          <div style={headerLeftStyle}>
            <Icon name={section.icon as IconName} size="md" style={{ flexShrink: 0, color: 'var(--lk-fg-2)' }} />
            <h1 style={headerNameStyle}>{section.label}</h1>
          </div>
          {description && <p style={headerDescStyle}>{description}</p>}
        </div>
        {headerActions && <div style={headerRightStyle}>{headerActions}</div>}
      </header>

      {/* Content */}
      {flush ? (
        <div style={contentFlushStyle} role="main" aria-label={`Conteúdo: ${section.label}`}>
          {children}
        </div>
      ) : (
        <div style={contentStyle} role="main" aria-label={`Conteúdo: ${section.label}`}>
          <div style={contentInnerStyle}>{children}</div>
        </div>
      )}
    </div>
  );
}
