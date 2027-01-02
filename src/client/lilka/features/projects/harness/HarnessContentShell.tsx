import { type CSSProperties, type ReactNode, useCallback, useMemo, useState } from 'react';
import { PageBreadcrumbs, PageHeader } from '@/client/lilka/components/shells/pageHeader';
import { t as uiText } from '@/client/lilka/i18n';
import { useOptionalActiveProject } from '../contexts/ActiveProjectContext';
import { HarnessEditorChromeContext } from './HarnessEditorChromeContext';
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

function HarnessBreadcrumbRow({
  section,
  scopeLabel,
  onBreadcrumbSectionClick,
}: {
  section: HarnessSectionDef;
  scopeLabel: string;
  onBreadcrumbSectionClick?: () => void;
}) {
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

  return (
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
}

function HarnessSectionSelect({
  sectionId,
  categoryLabel,
  sectionOptions,
  onSectionSelect,
  showSectionPicker,
}: {
  sectionId: string;
  categoryLabel: string;
  sectionOptions: HarnessSectionDef[];
  onSectionSelect: (section: HarnessSectionDef) => void;
  showSectionPicker: boolean;
}) {
  return (
    <select
      className={`${styles.mobileSectionSelect} ${showSectionPicker ? styles.sectionPickerVisible : ''} lk-select lk-control-compact`}
      value={sectionId}
      onChange={(event) => {
        const target = sectionOptions.find((option) => option.id === event.target.value);
        if (target) onSectionSelect(target);
      }}
      aria-label={uiText('projects.select.section.of.eae7b8', { value0: categoryLabel })}
    >
      {sectionOptions.map((option) => (
        <option key={option.id} value={option.id}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

function HarnessShellBody({ sectionLabel, isFlushMode, children }: { sectionLabel: string; isFlushMode: boolean; children: ReactNode }) {
  const ariaLabel = uiText('projects.content.8d8208', { value0: sectionLabel });
  if (isFlushMode) {
    return (
      <section style={contentFlushStyle} aria-label={ariaLabel}>
        {children}
      </section>
    );
  }
  return (
    <section style={{ ...contentStyle, padding: undefined }} className={styles.content} aria-label={ariaLabel}>
      <div style={{ ...contentInnerStyle, maxWidth: undefined }} className={styles.contentInner}>
        {children}
      </div>
    </section>
  );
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
  const [focusedEditorCount, setFocusedEditorCount] = useState(0);
  const [compactBarSlot, setCompactBarSlot] = useState<HTMLDivElement | null>(null);

  const enterFocusedEditor = useCallback(() => {
    setFocusedEditorCount((count) => count + 1);
  }, []);

  const leaveFocusedEditor = useCallback(() => {
    setFocusedEditorCount((count) => Math.max(0, count - 1));
  }, []);

  const chromeContextValue = useMemo(
    () => ({
      enterFocusedEditor,
      leaveFocusedEditor,
      compactBarSlot,
      scopeLabel,
      sourcePath: section.sourcePath,
    }),
    [enterFocusedEditor, leaveFocusedEditor, compactBarSlot, scopeLabel, section.sourcePath],
  );

  const isCompactMode = compactBreadcrumbOnly || focusedEditorCount > 0;
  const isFlushMode = Boolean(flush || isCompactMode);
  const breadcrumbRow = <HarnessBreadcrumbRow section={section} scopeLabel={scopeLabel} onBreadcrumbSectionClick={onBreadcrumbSectionClick} />;

  return (
    <div style={shellStyle} className={styles.shell} data-harness-content-shell>
      {isCompactMode ? (
        <div className={styles.compactTopBar} data-harness-compact-bar="true">
          {focusedEditorCount === 0 ? breadcrumbRow : null}
          <div ref={setCompactBarSlot} className={styles.compactBarSlot} />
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
            <HarnessSectionSelect
              sectionId={section.id}
              categoryLabel={categoryConfig?.label ?? category}
              sectionOptions={sectionOptions}
              onSectionSelect={onSectionSelect}
              showSectionPicker={showSectionPicker}
            />
          ) : null}
        </PageHeader>
      )}

      <HarnessEditorChromeContext.Provider value={chromeContextValue}>
        <HarnessShellBody sectionLabel={section.label} isFlushMode={isFlushMode}>
          {children}
        </HarnessShellBody>
      </HarnessEditorChromeContext.Provider>
    </div>
  );
}
