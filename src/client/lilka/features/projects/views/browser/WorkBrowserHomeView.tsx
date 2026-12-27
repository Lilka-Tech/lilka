import { useEffect, useMemo, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { WorkBrowserProfilePanel, type WorkBrowserProfileTabId } from './profile/WorkBrowserProfilePanel';
import styles from './WorkBrowserHomeView.module.css';
import { resolveWorkBrowserTabFavicon } from './workBrowserFavicon';
import {
  collectWorkBrowserBookmarkEntries,
  createWorkBrowserBookmark,
  isWorkBrowserFolderNode,
  readWorkBrowserFavorites,
  subscribeWorkBrowserFavorites,
  type WorkBrowserFavoritesSnapshot,
  type WorkBrowserTreeNode,
} from './workBrowserFavoritesStorage';
import type { WorkBrowserTab } from './workBrowserTabsStorage';

function tabDisplayTitle(tab: WorkBrowserTab): string {
  const title = tab.title.trim();
  if (title && title !== tab.url) return title;
  try {
    return new URL(tab.url).hostname;
  } catch {
    return tab.url;
  }
}

function RowFavicon({ url, faviconUrl }: { url: string; faviconUrl?: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = resolveWorkBrowserTabFavicon(url, faviconUrl);
  if (!src || failedSrc === src) {
    return <Icon name="Web" size="sm" className={styles.faviconFallback} />;
  }
  return <img src={src} alt="" width={14} height={14} className={styles.favicon} onError={() => setFailedSrc(src)} />;
}

function BookmarkListNodes({
  nodes,
  depth = 0,
  onOpenBookmark,
}: {
  nodes: WorkBrowserTreeNode[];
  depth?: number;
  onOpenBookmark: (url: string, title?: string) => void;
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  return (
    <ul className={styles.listGroup} style={{ paddingLeft: depth > 0 ? 14 : 0 }}>
      {nodes.map((node) => {
        if (isWorkBrowserFolderNode(node)) {
          const isOpen = !collapsed.has(node.id);
          return (
            <li key={node.id} className={styles.folderGroup}>
              <button
                type="button"
                className={styles.listRow}
                aria-expanded={isOpen}
                onClick={() =>
                  setCollapsed((current) => {
                    const next = new Set(current);
                    if (next.has(node.id)) next.delete(node.id);
                    else next.add(node.id);
                    return next;
                  })
                }
              >
                <Icon name={isOpen ? 'Chev' : 'ChevR'} size="sm" className={styles.chevronIcon} />
                <Icon name="Folder" size="sm" className={styles.folderIcon} />
                <span className={styles.rowTitle}>{node.title}</span>
              </button>
              {isOpen && node.children.length > 0 ? <BookmarkListNodes nodes={node.children} depth={depth + 1} onOpenBookmark={onOpenBookmark} /> : null}
            </li>
          );
        }

        return (
          <li key={node.id} className={styles.listItem}>
            <button
              type="button"
              className={styles.listRow}
              title={node.url}
              data-browser-home-bookmark={node.id}
              onClick={() => onOpenBookmark(node.url, node.title)}
            >
              <RowFavicon url={node.url} />
              <span className={styles.rowBody}>
                <span className={styles.rowTitle}>{node.title}</span>
                <span className={styles.rowUrl}>{node.url}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export interface WorkBrowserHomeViewProps {
  projectId: string;
  activeTab: WorkBrowserTab | null;
  onOpenBookmark: (url: string, title?: string) => void;
  onProfileMutated?: () => void;
  onReloadTabs?: () => void;
}

/**
 * Bookmark selector for the Project Work Browser panel (shown when no tabs are
 * open, when opening a new tab, or via the leading pinned globe tab). Displays
 * all project bookmarks for selection and keeps Browser Settings accessible
 * inline.
 */
export function WorkBrowserHomeView({ projectId, activeTab, onOpenBookmark, onProfileMutated, onReloadTabs }: WorkBrowserHomeViewProps) {
  const [mode, setMode] = useState<'bookmarks' | 'settings'>('bookmarks');
  const [settingsInitialTab, setSettingsInitialTab] = useState<WorkBrowserProfileTabId>('overview');
  const [favorites, setFavorites] = useState<WorkBrowserFavoritesSnapshot>(() => readWorkBrowserFavorites(projectId));

  useEffect(() => {
    setFavorites(readWorkBrowserFavorites(projectId));
    return subscribeWorkBrowserFavorites(projectId, setFavorites);
  }, [projectId]);

  const bookmarkEntries = useMemo(() => collectWorkBrowserBookmarkEntries(favorites.roots), [favorites.roots]);
  const isCurrentBookmarked = Boolean(activeTab && bookmarkEntries.some((entry) => entry.url === activeTab.url));

  const handleBookmarkActiveTab = () => {
    if (!activeTab || isCurrentBookmarked) return;
    createWorkBrowserBookmark(projectId, tabDisplayTitle(activeTab), activeTab.url);
    setFavorites(readWorkBrowserFavorites(projectId));
    onProfileMutated?.();
  };

  return (
    <section className={styles.root} data-browser-home-view="true" aria-label={uiText('components.browser.d4fd11')}>
      <div className={styles.header}>
        <div className={styles.modeSwitch} role="tablist" aria-label={uiText('components.browser.d4fd11')}>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'bookmarks'}
            className={mode === 'bookmarks' ? `${styles.modeTab} ${styles.modeTabActive}` : styles.modeTab}
            onClick={() => setMode('bookmarks')}
          >
            <Icon name="Star" size="sm" />
            <span>{uiText('browser.home.bookmarks')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'settings'}
            data-browser-home-settings-tab="true"
            className={mode === 'settings' ? `${styles.modeTab} ${styles.modeTabActive}` : styles.modeTab}
            onClick={() => {
              setSettingsInitialTab('overview');
              setMode('settings');
            }}
          >
            <Icon name="Settings" size="sm" />
            <span>{uiText('browser.home.settings')}</span>
          </button>
        </div>

        {mode === 'bookmarks' && activeTab ? (
          <div className={styles.headerActions}>
            <button
              type="button"
              className={isCurrentBookmarked ? `${styles.actionBtn} ${styles.actionBtnActive}` : styles.actionBtn}
              aria-label={uiText('browser.home.saveActiveTab')}
              title={isCurrentBookmarked ? uiText('browser.home.savedBadge') : uiText('browser.home.saveActiveTab')}
              disabled={isCurrentBookmarked}
              onClick={handleBookmarkActiveTab}
            >
              <Icon name="Star" size="sm" />
            </button>
          </div>
        ) : null}
      </div>

      <div className={styles.scrollBody}>
        {mode === 'settings' ? (
          <div className={styles.settingsBody} data-browser-home-settings="true">
            <WorkBrowserProfilePanel
              key={settingsInitialTab}
              projectId={projectId}
              initialTab={settingsInitialTab}
              onProfileMutated={onProfileMutated}
              onReloadTabs={onReloadTabs}
              onOpenUrl={(url) => onOpenBookmark(url)}
            />
          </div>
        ) : (
          <div className={styles.sections}>
            <div className={styles.section} data-browser-home-bookmarks-section="true">
              <div className={styles.sectionHeader}>
                <span className={styles.sectionTitle}>{uiText('browser.home.bookmarks')}</span>
                <span className={styles.sectionCount}>{bookmarkEntries.length}</span>
              </div>
              {favorites.roots.length === 0 ? (
                <div className={styles.emptyState}>
                  <p className={styles.emptyText} role="status">
                    {uiText('browser.bookmarks.empty')}
                  </p>
                  <button
                    type="button"
                    className={styles.emptyActionBtn}
                    onClick={() => {
                      setSettingsInitialTab('bookmarks');
                      setMode('settings');
                    }}
                  >
                    <Icon name="Plus" size="sm" />
                    <span>{uiText('browser.home.manageBookmarks')}</span>
                  </button>
                </div>
              ) : (
                <BookmarkListNodes nodes={favorites.roots} onOpenBookmark={onOpenBookmark} />
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
