import { type CSSProperties, createContext, type ReactNode, useContext } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './editorialShells.module.css';

const ContentLandmarkContext = createContext(false);

// --- Styles ---

const shellStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
  background: 'transparent',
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
  border: '1px solid transparent',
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

const contentInnerStyle: CSSProperties = {
  width: '100%',
  maxWidth: 900,
  marginInline: 'auto',
  padding: 20,
  display: 'flex',
  flexDirection: 'column',
  gap: 20,
};

// --- Types ---

export interface ContentSection {
  id: string;
  label: string;
  icon: string;
  group?: string;
}

export interface ContentShellProps {
  /** Breadcrumb segments. First is always the root module name. */
  breadcrumbs: string[];
  /** Resource name shown in header. */
  title: string;
  /** Parent surface already owns the title and breadcrumb. */
  hideHeader?: boolean;
  /** Hide only the breadcrumb nav while keeping the header. */
  hideBreadcrumb?: boolean;
  /** Optional description below title. */
  description?: string | null;
  /** Icon displayed before the title. */
  icon?: string;
  /** Emoji displayed before the title. */
  /** Actions rendered on the right side of the header. */
  headerActions?: ReactNode;
  /** Section nav items. If provided, renders a sub-navigation sidebar within the content area. */
  sections?: ContentSection[];
  /** Active section ID. Required when `sections` is provided. */
  activeSection?: string;
  /** Callback when a section is selected. */
  onSectionChange?: (sectionId: string) => void;
  /** Whether to constrain content width (default: true). Set to false for full-width content. */
  constrainWidth?: boolean;
  /** Content to render in the main area. */
  children: ReactNode;
  variant?: 'default' | 'editorial';
}

// --- Component ---

export function ContentShell({
  breadcrumbs,
  title,
  description,
  icon,
  headerActions,
  sections,
  activeSection,
  onSectionChange,
  constrainWidth = true,
  variant = 'default',
  hideHeader = false,
  hideBreadcrumb = false,
  children,
}: ContentShellProps) {
  const nestedContent = useContext(ContentLandmarkContext);
  const ContentRegion = nestedContent ? 'section' : 'main';
  const hasSectionNav = sections && sections.length > 0;
  const editorial = variant === 'editorial';

  return (
    <ContentLandmarkContext.Provider value={true}>
      <div style={shellStyle} className={editorial ? styles.contentShell : undefined}>
        {/* Breadcrumb */}
        {!hideHeader && !hideBreadcrumb && !editorial && (
          <nav style={breadcrumbStyle} aria-label="Breadcrumb">
            {breadcrumbs.map((segment, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: breadcrumb segments may repeat, index ensures uniqueness
              <span key={i}>
                {i > 0 && <span style={breadcrumbSepStyle}> › </span>}
                <span style={i === breadcrumbs.length - 1 ? { color: 'var(--lk-fg-2)', fontWeight: 600 } : undefined}>{segment}</span>
              </span>
            ))}
          </nav>
        )}

        {/* Header */}
        {!hideHeader && (
          <header
            style={editorial ? { ...headerStyle, padding: undefined, background: undefined } : headerStyle}
            className={editorial ? styles.contentHeader : undefined}
          >
            <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 }}>
              {editorial && (
                <nav className={styles.contentContext} aria-label="Breadcrumb">
                  {breadcrumbs.map((segment, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: breadcrumb segments may repeat, index keeps each occurrence addressable
                    <span key={`${segment}-${i}`}>
                      {i > 0 ? <span style={breadcrumbSepStyle}> › </span> : null}
                      <span>{segment}</span>
                    </span>
                  ))}
                </nav>
              )}
              <div style={headerLeftStyle}>
                {icon && <Icon name={icon as IconName} size="md" style={{ flexShrink: 0, color: 'var(--lk-fg-2)' }} />}
                <h1 style={editorial ? { ...headerNameStyle, fontSize: undefined } : headerNameStyle} className={editorial ? styles.contentTitle : undefined}>
                  {title}
                </h1>
              </div>
              {description && (
                <p style={headerDescStyle} className={editorial ? styles.contentDescription : undefined}>
                  {description}
                </p>
              )}
            </div>
            {headerActions && <div style={headerRightStyle}>{headerActions}</div>}
          </header>
        )}

        {/* Body */}
        {hasSectionNav ? (
          <div style={bodyStyle}>
            <SectionNav sections={sections} activeSection={activeSection ?? ''} onSectionChange={onSectionChange} />
            <ContentRegion style={contentStyle} className={editorial ? styles.contentMain : undefined} aria-label={title}>
              {constrainWidth ? (
                <div
                  style={editorial ? { ...contentInnerStyle, maxWidth: undefined, padding: undefined } : contentInnerStyle}
                  className={editorial ? styles.contentInner : undefined}
                >
                  {children}
                </div>
              ) : (
                children
              )}
            </ContentRegion>
          </div>
        ) : (
          <ContentRegion style={contentStyle} className={editorial ? styles.contentMain : undefined} aria-label={title}>
            {constrainWidth ? (
              <div
                style={editorial ? { ...contentInnerStyle, maxWidth: undefined, padding: undefined } : contentInnerStyle}
                className={editorial ? styles.contentInner : undefined}
              >
                {children}
              </div>
            ) : (
              children
            )}
          </ContentRegion>
        )}
      </div>
    </ContentLandmarkContext.Provider>
  );
}

// --- Section Nav ---

function SectionNav({
  sections,
  activeSection,
  onSectionChange,
}: {
  sections: ContentSection[];
  activeSection: string;
  onSectionChange?: (sectionId: string) => void;
}) {
  const groups = groupSections(sections);

  return (
    <nav style={sectionNavStyle} aria-label={uiText('components.sections.cec5a3')}>
      {groups.map(({ group, items }) => (
        <div key={group}>
          {group !== '_ungrouped' && <div style={sectionGroupLabelStyle}>{group}</div>}
          {items.map((section) => {
            const isActive = section.id === activeSection;
            return (
              <button
                key={section.id}
                type="button"
                onClick={() => onSectionChange?.(section.id)}
                style={{ ...sectionItemStyle, ...(isActive ? sectionItemActiveStyle : {}) }}
                aria-current={isActive ? 'page' : undefined}
              >
                <Icon name={section.icon as IconName} size="sm" style={{ color: isActive ? 'var(--lk-accent)' : 'var(--lk-fg-3)' }} />
                {section.label}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

function groupSections(sections: ContentSection[]): { group: string; items: ContentSection[] }[] {
  const groups: { group: string; items: ContentSection[] }[] = [];
  for (const section of sections) {
    const groupName = section.group ?? '_ungrouped';
    const existing = groups.find((g) => g.group === groupName);
    if (existing) {
      existing.items.push(section);
    } else {
      groups.push({ group: groupName, items: [section] });
    }
  }
  return groups;
}
