import responsiveStyles from './ResourceEditorShell.module.css';
import type { CSSProperties, ReactNode } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { t as uiText } from '@/client/lilka/i18n';
import type { ResourceSectionDef, SaveStatus, WorkshopResourceType } from './workshop.types';
import { WORKSHOP_RESOURCE_TYPES } from './workshop.types';

// --- Styles ---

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
  flexDirection: 'column',
  gap: 2,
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
};

const headerRightStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flexShrink: 0,
};

const saveStatusStyle: CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  padding: '4px 8px',
  borderRadius: 4,
};

const bodyStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'row',
  overflow: 'hidden',
};

const sectionNavStyle: CSSProperties = {
  width: 180,
  minWidth: 160,
  display: 'flex',
  flexDirection: 'column',
  padding: '12px 8px',
  overflowY: 'auto',
  flexShrink: 0,
  borderRight: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
};

const sectionGroupLabelStyle: CSSProperties = {
  fontSize: 10,
  fontWeight: 700,
  color: 'var(--lk-fg-3)',
  textTransform: 'uppercase',
  letterSpacing: 0.5,
  padding: '8px 10px 4px',
  marginTop: 4,
};

const sectionItemStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '7px 10px',
  borderRadius: 6,
  borderWidth: 1,
  borderStyle: 'solid',
  borderColor: 'transparent',
  background: 'transparent',
  cursor: 'pointer',
  fontFamily: 'var(--lk-ff)',
  fontSize: 12,
  fontWeight: 500,
  color: 'var(--lk-fg-3)',
  width: '100%',
  textAlign: 'left',
  transition: 'background 0.1s, color 0.1s',
};

const sectionItemActiveStyle: CSSProperties = {
  background: 'var(--lk-accent-soft)',
  color: 'var(--lk-accent)',
  fontWeight: 600,
  borderColor: 'color-mix(in oklab, var(--lk-accent) 30%, transparent)',
};

const contentStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  overflow: 'auto',
};

// --- Component ---

const readOnlyBadgeStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  fontSize: 11,
  fontWeight: 600,
  color: 'var(--lk-fg-3)',
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
  borderRadius: 4,
  padding: '3px 8px',
};

export interface ResourceEditorShellProps {
  resourceType: WorkshopResourceType;
  resourceName: string;
  resourceDescription?: string | null;
  sections: ResourceSectionDef[];
  activeSection: string;
  onSectionChange: (section: string) => void;
  saveStatus?: SaveStatus;
  headerActions?: ReactNode;
  readOnly?: boolean;
  readOnlyLabel?: string;
  hideBreadcrumb?: boolean;
  hideProjectContext?: boolean;
  children: ReactNode;
}

export function ResourceEditorShell({
  resourceType,
  resourceName,
  resourceDescription,
  sections,
  activeSection,
  onSectionChange,
  saveStatus,
  headerActions,
  readOnly,
  readOnlyLabel = uiText('components.read.only.355af7'),
  hideBreadcrumb = false,
  hideProjectContext = false,
  children,
}: ResourceEditorShellProps) {
  const typeConfig = WORKSHOP_RESOURCE_TYPES.find((t) => t.id === resourceType) ?? WORKSHOP_RESOURCE_TYPES[0];

  // Group sections by group
  const groups = groupSections(sections);

  return (
    <div className={responsiveStyles.shell} style={shellStyle}>
      {!hideBreadcrumb && (
        <nav style={breadcrumbStyle} aria-label="Breadcrumb">
          <span>Workshop</span>
          <span style={breadcrumbSepStyle}>›</span>
          <span>{typeConfig.label}</span>
          <span style={breadcrumbSepStyle}>›</span>
          <span style={{ color: 'var(--lk-fg-2)', fontWeight: 600 }}>{resourceName || uiText('components.unnamed.54e5aa')}</span>
        </nav>
      )}

      {/* Header */}
      <header style={headerStyle}>
        <div style={headerLeftStyle}>
          <h1 style={headerNameStyle}>{resourceName || uiText('components.unnamed.54e5aa')}</h1>
          {resourceDescription && <p style={headerDescStyle}>{resourceDescription}</p>}
        </div>
        <div style={headerRightStyle}>
          {readOnly ? (
            <span style={readOnlyBadgeStyle}>
              <Icon name="Lock" size="sm" style={{ color: 'var(--lk-fg-3)' }} />
              {readOnlyLabel}
            </span>
          ) : !hideProjectContext ? (
            <span style={readOnlyBadgeStyle}>{uiText('workshop.editing.in.project.493642')}</span>
          ) : null}
          {saveStatus && <SaveStatusIndicator status={saveStatus} />}
          {headerActions}
        </div>
      </header>

      {/* Body: section nav + content */}
      <div className={responsiveStyles.body} style={bodyStyle} data-resource-editor-body>
        <nav className={responsiveStyles.navigation} data-resource-editor-nav style={sectionNavStyle} aria-label={uiText('workshop.editor.sections.1b6a2e')}>
          {groups.map(({ group, items }) => (
            <div key={group}>
              <div data-section-group-label style={sectionGroupLabelStyle}>
                {group}
              </div>
              {items.map((section) => {
                const isActive = section.id === activeSection;
                return (
                  <button
                    key={section.id}
                    type="button"
                    onClick={() => onSectionChange(section.id)}
                    style={{
                      ...sectionItemStyle,
                      ...(isActive ? sectionItemActiveStyle : {}),
                    }}
                    aria-current={isActive ? 'page' : undefined}
                  >
                    <Icon
                      name={section.icon as IconName}
                      size="sm"
                      style={{
                        color: isActive ? 'var(--lk-accent)' : 'var(--lk-fg-3)',
                      }}
                    />
                    {section.label}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <section style={contentStyle} aria-label={uiText('workshop.editor.content.179180')}>
          {children}
        </section>
      </div>
    </div>
  );
}

function SaveStatusIndicator({ status }: { status: SaveStatus }) {
  const config = {
    saved: {
      label: uiText('components.saved.d569ac'),
      color: 'var(--lk-fg-3)',
      icon: 'Check' as IconName,
    },
    saving: {
      label: uiText('common.saving'),
      color: 'var(--lk-accent)',
      icon: 'Refresh' as IconName,
    },
    dirty: {
      label: uiText('console.unsaved.changes.2dc981'),
      color: 'var(--lk-warning, #f59e0b)',
      icon: 'Pencil' as IconName,
    },
    error: {
      label: uiText('workshop.failed.to.save.c3be11'),
      color: 'var(--lk-error, #ef4444)',
      icon: 'X' as IconName,
    },
  };

  const { label, color, icon } = config[status];

  return (
    <span style={{ ...saveStatusStyle, color }}>
      <Icon name={icon} size="sm" style={{ color }} />
      {label}
    </span>
  );
}

function groupSections(sections: ResourceSectionDef[]): { group: string; items: ResourceSectionDef[] }[] {
  const groups: { group: string; items: ResourceSectionDef[] }[] = [];
  for (const section of sections) {
    const groupName = section.group ?? uiText('components.general.b6748d');
    const existing = groups.find((g) => g.group === groupName);
    if (existing) {
      existing.items.push(section);
    } else {
      groups.push({ group: groupName, items: [section] });
    }
  }
  return groups;
}
