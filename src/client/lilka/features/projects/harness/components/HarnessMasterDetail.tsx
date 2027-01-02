import { type ReactNode, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { FormField } from '@/client/lilka/components/molecules/FormField/FormField';
import { EditorialPanel, editorialStyles } from '@/client/lilka/components/ui/EditorialSurface';
import { t as uiText } from '@/client/lilka/i18n';
import { useHarnessEditorChrome } from '../HarnessEditorChromeContext';

export interface HarnessResourceSwitchOption {
  id: string;
  label: string;
}

export interface HarnessMasterDetailProps {
  listTitle: string;
  count?: number;
  headerActions?: ReactNode;
  search?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  searchAriaLabel?: string;
  filterSlot?: ReactNode;
  listContent: ReactNode;
  detailContent: ReactNode;
  listAriaLabel?: string;
  detailAriaLabel?: string;
  /** When true, displays the focused full-bleed editor with a unified compact top bar. */
  hasSelection?: boolean;
  /** Currently selected resource ID for the quick switcher inside editor view. */
  selectedId?: string | null;
  /** Callback to return from the focused editor back to the catalog list. */
  onClearSelection?: () => void;
  /** Optional resource list allowing instant switching without leaving the editor view. */
  switcherOptions?: HarnessResourceSwitchOption[];
  /** Callback invoked when picking another item from the editor quick switcher. */
  onSwitchSelection?: (id: string) => void;
}

interface FocusedTopBarContentProps {
  listTitle: string;
  listAriaLabel?: string;
  selectedId: string | null;
  onClearSelection?: () => void;
  switcherOptions: HarnessResourceSwitchOption[];
  onSwitchSelection?: (id: string) => void;
  headerActions?: ReactNode;
  showHarnessCrumb: boolean;
  scopeLabel?: string;
  sourcePath?: string;
}

function FocusedBreadcrumb({ showHarnessCrumb, listTitle, onClearSelection }: { showHarnessCrumb: boolean; listTitle: string; onClearSelection?: () => void }) {
  return (
    <nav aria-label={uiText('components.breadcrumb.label')} className={editorialStyles.focusedBreadcrumb}>
      {showHarnessCrumb ? (
        <>
          <span className={editorialStyles.focusedCrumbRoot}>Harness</span>
          <span className={editorialStyles.focusedCrumbSep} aria-hidden="true">
            ›
          </span>
        </>
      ) : null}
      {onClearSelection ? (
        <Button type="button" variant="ghost" size="sm" className={editorialStyles.focusedBackBtn} onClick={onClearSelection}>
          <Icon name="ChevL" size="sm" />
          {listTitle}
        </Button>
      ) : (
        <span className={editorialStyles.paneTitle}>{listTitle}</span>
      )}
    </nav>
  );
}

function FocusedScopePill({ scopeLabel, sourcePath }: { scopeLabel: string; sourcePath?: string }) {
  return (
    <span className={editorialStyles.focusedScopePill} data-harness-scope-pill="true">
      <span>{scopeLabel}</span>
      {sourcePath ? (
        <>
          <span className={editorialStyles.focusedScopeSep} aria-hidden="true">
            /
          </span>
          <code className="lk-mono">{sourcePath}</code>
        </>
      ) : null}
    </span>
  );
}

function FocusedSwitcher({
  listTitle,
  listAriaLabel,
  selectedId,
  switcherOptions,
  onSwitchSelection,
}: {
  listTitle: string;
  listAriaLabel?: string;
  selectedId: string | null;
  switcherOptions: HarnessResourceSwitchOption[];
  onSwitchSelection: (id: string) => void;
}) {
  return (
    <>
      <span className={editorialStyles.focusedCrumbSep} aria-hidden="true">
        ›
      </span>
      <select
        className={editorialStyles.focusedSwitcher}
        aria-label={listAriaLabel ?? listTitle}
        value={selectedId ?? ''}
        onChange={(event) => {
          if (event.target.value) onSwitchSelection(event.target.value);
        }}
      >
        {switcherOptions.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    </>
  );
}

function FocusedTopBarContent({
  listTitle,
  listAriaLabel,
  selectedId,
  onClearSelection,
  switcherOptions,
  onSwitchSelection,
  headerActions,
  showHarnessCrumb,
  scopeLabel,
  sourcePath,
}: FocusedTopBarContentProps) {
  const showSwitcher = switcherOptions.length > 1 && onSwitchSelection;
  return (
    <div className={editorialStyles.focusedTopBarInner}>
      <div className={editorialStyles.focusedTopBarLeft}>
        <FocusedBreadcrumb showHarnessCrumb={showHarnessCrumb} listTitle={listTitle} onClearSelection={onClearSelection} />
        {showSwitcher ? (
          <FocusedSwitcher
            listTitle={listTitle}
            listAriaLabel={listAriaLabel}
            selectedId={selectedId}
            switcherOptions={switcherOptions}
            onSwitchSelection={onSwitchSelection}
          />
        ) : null}
        {scopeLabel ? <FocusedScopePill scopeLabel={scopeLabel} sourcePath={sourcePath} /> : null}
      </div>
      {headerActions ? <div className={editorialStyles.inlineActions}>{headerActions}</div> : null}
    </div>
  );
}

/**
 * Shared editorial container used by every editable Harness Resource page
 * (Agents, Lines, Commands, Tools, Hooks, Skills, Knowledge, Triggers).
 * Renders a spacious EditorialPanel catalog when browsing, and transitions to
 * a full-bleed focused editor with a single unified compact top bar when editing.
 */
export function HarnessMasterDetail({
  listTitle,
  count,
  headerActions,
  search,
  onSearchChange,
  searchPlaceholder,
  searchAriaLabel,
  filterSlot,
  listContent,
  detailContent,
  listAriaLabel,
  detailAriaLabel,
  hasSelection = false,
  selectedId = null,
  onClearSelection,
  switcherOptions = [],
  onSwitchSelection,
}: HarnessMasterDetailProps) {
  const chrome = useHarnessEditorChrome();
  const enterFocusedEditor = chrome?.enterFocusedEditor;
  const leaveFocusedEditor = chrome?.leaveFocusedEditor;

  useLayoutEffect(() => {
    if (!enterFocusedEditor || !leaveFocusedEditor || !hasSelection) return;
    enterFocusedEditor();
    return () => leaveFocusedEditor();
  }, [enterFocusedEditor, leaveFocusedEditor, hasSelection]);

  const showToolbar = Boolean(onSearchChange || filterSlot);

  if (hasSelection) {
    const topBar = (
      <FocusedTopBarContent
        listTitle={listTitle}
        listAriaLabel={listAriaLabel}
        selectedId={selectedId}
        onClearSelection={onClearSelection}
        switcherOptions={switcherOptions}
        onSwitchSelection={onSwitchSelection}
        headerActions={headerActions}
        showHarnessCrumb={Boolean(chrome)}
        scopeLabel={chrome?.scopeLabel}
        sourcePath={chrome?.sourcePath}
      />
    );

    if (chrome) {
      return (
        <>
          {chrome.compactBarSlot ? createPortal(topBar, chrome.compactBarSlot) : null}
          <section
            className={editorialStyles.focusedEditorSurface}
            data-harness-master-detail
            data-harness-view="editor"
            aria-label={detailAriaLabel ?? `${listTitle} editor`}
          >
            {detailContent}
          </section>
        </>
      );
    }

    return (
      <div className={editorialStyles.focusedEditorShell} data-harness-master-detail data-harness-view="editor">
        <div className={editorialStyles.focusedTopBar}>{topBar}</div>
        <section className={editorialStyles.focusedEditorSurface} aria-label={detailAriaLabel ?? `${listTitle} editor`}>
          {detailContent}
        </section>
      </div>
    );
  }

  return (
    <div className={editorialStyles.stack} data-harness-master-detail data-harness-view="catalog">
      <EditorialPanel title={listTitle} badge={count !== undefined ? <Chip className="lk-mono">{count}</Chip> : undefined} actions={headerActions} flush>
        {showToolbar ? (
          <div className={editorialStyles.catalogToolbar}>
            {onSearchChange ? (
              <div className={editorialStyles.catalogSearch}>
                <FormField
                  placeholder={searchPlaceholder}
                  aria-label={searchAriaLabel ?? searchPlaceholder ?? listTitle}
                  value={search ?? ''}
                  onChange={(event) => onSearchChange(event.target.value)}
                />
              </div>
            ) : null}
            {filterSlot ? <div className={editorialStyles.catalogFilter}>{filterSlot}</div> : null}
          </div>
        ) : null}

        <section className={editorialStyles.catalogList} aria-label={listAriaLabel ?? listTitle}>
          {listContent}
        </section>
      </EditorialPanel>
    </div>
  );
}
