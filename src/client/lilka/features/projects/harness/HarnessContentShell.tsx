import type { CSSProperties, ReactNode } from 'react';
import { PageBreadcrumbs, PageHeader } from '@/client/lilka/components/shells/pageHeader';
import { t as uiText } from '@/client/lilka/i18n';
import { useOptionalActiveProject } from '../contexts/ActiveProjectContext';
import styles from './HarnessEditorial.module.css';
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
  maxWidth: 'var(--lk-content-max)',
  marginInline: 'auto',
  display: 'flex',
  flexDirection: 'column',
  gap: 20,
  // Fill the frame when the section owns its own full-height layout (e.g. the
  // triggers split) without compressing pages whose content is taller.
  minHeight: '100%',
  boxSizing: 'border-box',
};

export interface HarnessContentShellProps {
  section: HarnessSectionDef;
  category: HarnessCategory;
  description?: string;
  headerActions?: ReactNode;
  flush?: boolean;
  children: ReactNode;
  sectionOptions?: HarnessSectionDef[];
  onSectionSelect?: (section: HarnessSectionDef) => void;
  /** Show the header section picker when the side explorer is hidden. */
  showSectionPicker?: boolean;
  /** Render only the minimal breadcrumb bar at the top (avoids stacked headers when an embedded resource editor owns the page header). */
  compactBreadcrumbOnly?: boolean;
  /** Optional click handler on the section breadcrumb segment to return to the catalog. */
  onBreadcrumbSectionClick?: () => void;
}

export function HarnessContentShell({
  section,
  category,
  description,
  headerActions,
  flush,
  children,
  sectionOptions = [],
  onSectionSelect,
  showSectionPicker = false,
  compactBreadcrumbOnly = false,
  onBreadcrumbSectionClick,
}: HarnessContentShellProps) {
  const categoryConfig = HARNESS_CATEGORIES.find((c) => c.id === category);
  const activeProject = useOptionalActiveProject();
  const scopeLabel = activeProject?.project?.name?.trim() || uiText('harness.scope.project');
  const sectionCrumb = onBreadcrumbSectionClick ? (
    <button
      type="button"
      onClick={onBreadcrumbSectionClick}
      style={{
        border: 0,
        padding: 0,
        background: 'transparent',
        color: 'inherit',
        font: 'inherit',
        cursor: 'pointer',
      }}
    >
      {section.label}
    </button>
  ) : (
    section.label
  );

  const breadcrumbRow = (
    <div className={styles.headerContext}>
      <PageBreadcrumbs segments={['Harness', sectionCrumb]} style={{ padding: 0, border: 0, background: 'transparent' }} />
      <span className={styles.scopePill} data-harness-scope-pill="true">
        <span>{scopeLabel}</span>
        {section.sourcePath ? (
          <>
            <span className={styles.scopeSeparator} aria-hidden="true">
              /
            </span>
            <code className="lk-mono">{section.sourcePath}</code>
          </>
        ) : null}
      </span>
    </div>
  );

  return (
    <div style={shellStyle} className={styles.shell} data-harness-content-shell>
      {compactBreadcrumbOnly ? (
        <div
          style={{
            padding: '8px 18px',
            borderBottom: '1px solid var(--lk-border)',
            background: 'var(--lk-bg)',
            flexShrink: 0,
          }}
        >
          {breadcrumbRow}
        </div>
      ) : (
        <PageHeader
          beforeTitle={breadcrumbRow}
          icon={section.icon as Parameters<typeof PageHeader>[0]['icon']}
          title={section.label}
          description={description}
          actions={headerActions}
          className={styles.header}
        >
          {sectionOptions.length > 1 && onSectionSelect ? (
            <select
              className={`${styles.mobileSectionSelect} ${showSectionPicker ? styles.sectionPickerVisible : ''} lk-select lk-control-compact`}
              value={section.id}
              onChange={(event) => {
                const target = sectionOptions.find((option) => option.id === event.target.value);
                if (target) onSectionSelect(target);
              }}
              aria-label={uiText('projects.select.section.of.eae7b8', { value0: categoryConfig?.label ?? category })}
            >
              {sectionOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          ) : null}
        </PageHeader>
      )}

      {/* Content */}
      {flush ? (
        <section style={contentFlushStyle} aria-label={uiText('projects.content.8d8208', { value0: section.label })}>
          {children}
        </section>
      ) : (
        <section
          style={{ ...contentStyle, padding: undefined }}
          className={styles.content}
          aria-label={uiText('projects.content.8d8208', { value0: section.label })}
        >
          <div style={{ ...contentInnerStyle, maxWidth: undefined }} className={styles.contentInner}>
            {children}
          </div>
        </section>
      )}
    </div>
  );
}
