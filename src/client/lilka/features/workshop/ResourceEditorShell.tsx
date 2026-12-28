import type { CSSProperties, ReactNode } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { PageBreadcrumbs, PageHeader } from '@/client/lilka/components/shells/pageHeader';
import { EditorialTabs } from '@/client/lilka/components/ui/EditorialSurface';
import { t as uiText } from '@/client/lilka/i18n';
import responsiveStyles from './ResourceEditorShell.module.css';
import type { ResourceSectionDef, SaveStatus, WorkshopResourceType } from './workshop.types';
import { WORKSHOP_RESOURCE_TYPES } from './workshop.types';

const shellStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-panel)',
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
  padding: '8px 6px',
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
  padding: '6px 8px 2px',
  marginTop: 4,
};

const sectionItemStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '5px 8px',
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
  headerMeta?: ReactNode;
  readOnly?: boolean;
  readOnlyLabel?: string;
  hideBreadcrumb?: boolean;
  hideProjectContext?: boolean;
  layout?: 'tabs' | 'sidebar';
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
  headerMeta,
  readOnly,
  readOnlyLabel = uiText('components.read.only.355af7'),
  hideBreadcrumb = true,
  hideProjectContext = true,
  layout = 'tabs',
  children,
}: ResourceEditorShellProps) {
  const typeConfig = WORKSHOP_RESOURCE_TYPES.find((t) => t.id === resourceType) ?? WORKSHOP_RESOURCE_TYPES[0];
  const groups = groupSections(sections);

  return (
    <div className={responsiveStyles.shell} style={shellStyle}>
      {!hideBreadcrumb && <PageBreadcrumbs segments={['Harness', typeConfig.label, resourceName || uiText('components.unnamed.54e5aa')]} />}

      <PageHeader
        title={resourceName || uiText('components.unnamed.54e5aa')}
        description={resourceDescription}
        className={responsiveStyles.header}
        actions={
          <>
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
          </>
        }
      >
        {headerMeta}
      </PageHeader>

      {layout === 'tabs' ? (
        <>
          {sections.length > 1 ? (
            <div className={responsiveStyles.tabsBarWrap} data-resource-editor-tabs>
              <EditorialTabs
                items={sections.map((section) => ({
                  id: section.id,
                  label: section.label,
                  icon: <Icon name={section.icon as IconName} size="sm" />,
                }))}
                activeId={activeSection}
                onChange={onSectionChange}
                ariaLabel={uiText('workshop.editor.sections.1b6a2e')}
              />
            </div>
          ) : null}

          <section style={contentStyle} aria-label={uiText('workshop.editor.content.179180')}>
            {children}
          </section>
        </>
      ) : (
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
      )}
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
      color: 'var(--lk-warning)',
      icon: 'Pencil' as IconName,
    },
    error: {
      label: uiText('workshop.failed.to.save.c3be11'),
      color: 'var(--lk-error)',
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
