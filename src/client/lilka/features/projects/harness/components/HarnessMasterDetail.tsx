import type { ReactNode } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { FormField } from '@/client/lilka/components/molecules/FormField/FormField';
import { EditorialPanel, editorialStyles } from '@/client/lilka/components/ui/EditorialSurface';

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
  /** When true, displays the focused Settings-style editor card with a back bar instead of the catalog list. */
  hasSelection?: boolean;
  /** Currently selected resource ID for the quick switcher inside editor view. */
  selectedId?: string | null;
  /** Callback to return from the focused editor card back to the catalog list. */
  onClearSelection?: () => void;
  /** Optional resource list allowing instant switching without leaving the editor view. */
  switcherOptions?: HarnessResourceSwitchOption[];
  /** Callback invoked when picking another item from the editor quick switcher. */
  onSwitchSelection?: (id: string) => void;
}

/**
 * Shared Settings-aligned editorial container used by every editable Harness
 * Resource page (Agents, Lines, Commands, Tools, Hooks, Skills, Knowledge).
 * Renders a spacious EditorialPanel catalog when browsing, and transitions to
 * a full-width EditorialPanel editor with a back/switcher bar when editing.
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
  const showToolbar = Boolean(onSearchChange || filterSlot);

  if (hasSelection) {
    return (
      <div className={editorialStyles.stack} data-harness-master-detail data-harness-view="editor">
        <div className={editorialStyles.editorBackBar}>
          <div className={editorialStyles.editorBackLeft}>
            {onClearSelection ? (
              <Button type="button" variant="ghost" size="sm" onClick={onClearSelection}>
                <Icon name="ChevL" size="sm" />
                {listTitle}
              </Button>
            ) : (
              <span className={editorialStyles.paneTitle}>{listTitle}</span>
            )}
            {switcherOptions.length > 1 && onSwitchSelection ? (
              <select
                className={editorialStyles.scopeSelect}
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
            ) : null}
          </div>
          {headerActions ? <div className={editorialStyles.inlineActions}>{headerActions}</div> : null}
        </div>

        <section className={editorialStyles.editorCard} aria-label={detailAriaLabel ?? `${listTitle} editor`}>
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
