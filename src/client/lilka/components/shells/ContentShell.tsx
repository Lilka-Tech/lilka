import { createContext, type ReactNode, useContext } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './ContentShell.module.css';
import shellStyles from './editorialShells.module.css';
import { PageBreadcrumbs, PageHeader } from './pageHeader';

const ContentLandmarkContext = createContext(false);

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
      <div className={editorial ? `lk-content-shell ${styles.shell} ${shellStyles.contentShell}` : `lk-content-shell ${styles.shell}`}>
        {/* Breadcrumb */}
        {!hideHeader && !hideBreadcrumb && !editorial && <PageBreadcrumbs segments={breadcrumbs} />}

        {/* Header */}
        {!hideHeader && !editorial && (
          <PageHeader icon={icon as IconName | undefined} title={title} description={description ?? undefined} actions={headerActions} />
        )}
        {!hideHeader && editorial && (
          <header className={`${styles.header} ${shellStyles.contentHeader}`}>
            <Stack className={styles.headerStack}>
              <nav className={shellStyles.contentContext} aria-label={uiText('components.breadcrumb.label')}>
                {breadcrumbs.map((segment, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: breadcrumb segments may repeat, index keeps each occurrence addressable
                  <span key={`${segment}-${i}`}>
                    {i > 0 ? <span className={styles.breadcrumbSep}> › </span> : null}
                    <span>{segment}</span>
                  </span>
                ))}
              </nav>
              <div className={styles.headerLeft}>
                {icon && <Icon name={icon as IconName} size="md" className={styles.headerIcon} />}
                <h1 className={`${styles.headerName} ${shellStyles.contentTitle}`}>{title}</h1>
              </div>
              {description && (
                <Text as="p" size={12} tone="muted" leading={1.4} className={`${styles.headerDesc} ${shellStyles.contentDescription}`}>
                  {description}
                </Text>
              )}
            </Stack>
            {headerActions && <div className={styles.headerRight}>{headerActions}</div>}
          </header>
        )}

        {/* Body */}
        {hasSectionNav ? (
          <div className={`lk-content-shell-body ${styles.body}`}>
            <SectionNav sections={sections} activeSection={activeSection ?? ''} onSectionChange={onSectionChange} />
            <ContentRegion className={editorial ? `${styles.content} ${shellStyles.contentMain}` : styles.content} aria-label={title}>
              {constrainWidth ? (
                <div
                  className={editorial ? `${styles.contentInnerBase} ${shellStyles.contentInner}` : `${styles.contentInnerBase} ${styles.contentInnerDefault}`}
                >
                  {children}
                </div>
              ) : (
                children
              )}
            </ContentRegion>
          </div>
        ) : (
          <ContentRegion className={editorial ? `${styles.content} ${shellStyles.contentMain}` : styles.content} aria-label={title}>
            {constrainWidth ? (
              <div
                className={editorial ? `${styles.contentInnerBase} ${shellStyles.contentInner}` : `${styles.contentInnerBase} ${styles.contentInnerDefault}`}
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
    <nav className="lk-content-section-nav" aria-label={uiText('components.sections.cec5a3')}>
      {groups.map(({ group, items }) => (
        <div key={group}>
          {group !== '_ungrouped' && (
            <Text as="div" size={10} weight={700} tone="muted" className={styles.sectionGroupLabel}>
              {group}
            </Text>
          )}
          {items.map((section) => {
            const isActive = section.id === activeSection;
            return (
              <button
                key={section.id}
                type="button"
                onClick={() => onSectionChange?.(section.id)}
                className={`${styles.sectionItem} ${isActive ? styles.sectionItemActive : ''}`}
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
