import { type MouseEvent, useEffect, useMemo, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { WorkBrowserProfilePanel } from './profile/WorkBrowserProfilePanel';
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

function BookmarkListNodes({ nodes, depth = 0, onOpenUrl }: { nodes: WorkBrowserTreeNode[]; depth?: number; onOpenUrl: (url: string) => void }) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  return (
    <div className={styles.listGroup} style={{ paddingLeft: depth > 0 ? 14 : 0 }}>
      {nodes.map((node) => {
        if (isWorkBrowserFolderNode(node)) {
          const isOpen = expanded.has(node.id);
          return (
            <div key={node.id} className={styles.folderGroup}>
              <button
                type="button"
                className={styles.listRow}
                aria-expanded={isOpen}
                onClick={() =>
                  setExpanded((current) => {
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
              {isOpen && node.children.length > 0 ? <BookmarkListNodes nodes={node.children} depth={depth + 1} onOpenUrl={onOpenUrl} /> : null}
            </div>
          );
        }

        return (
          <button
            key={node.id}
            type="button"
            className={styles.listRow}
            title={node.url}
            data-browser-home-bookmark={node.id}
            onClick={() => onOpenUrl(node.url)}
          >
            <RowFavicon url={node.url} />
            <span className={styles.rowBody}>
              <span className={styles.rowTitle}>{node.title}</span>
              <span className={styles.rowUrl}>{node.url}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

export interface WorkBrowserHomeViewProps {
  projectId: string;
  tabs: WorkBrowserTab[];
  activeTabId: string | null;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (event: MouseEvent, tabId: string) => void;
  onNewTab: () => void;
  onOpenUrl: (url: string) => void;
  onProfileMutated?: () => void;
  onReloadTabs?: () => void;
}

/**
 * Main overview list for the Project Work Browser panel (opened via the leading
 * pinned globe tab). Displays open tabs, project bookmarks (when present), and
 * embeds Browser Settings (Profile, Bookmarks, Import, Cookies, Audit) inline so
 * the fixed bottom bar stays strictly focused on Back / Forward / Reload + URL.
 */
export function WorkBrowserHomeView({
  projectId,
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onNewTab,
  onOpenUrl,
  onProfileMutated,
  onReloadTabs,
}: WorkBrowserHomeViewProps) {
  const [mode, setMode] = useState<'list' | 'settings'>('list');
  const [favorites, setFavorites] = useState<WorkBrowserFavoritesSnapshot>(() => readWorkBrowserFavorites(projectId));

  useEffect(() => {
    setFavorites(readWorkBrowserFavorites(projectId));
    return subscribeWorkBrowserFavorites(projectId, setFavorites);
  }, [projectId]);

  const activeTab = useMemo(() => tabs.find((tab) => tab.id === activeTabId) ?? tabs[0] ?? null, [activeTabId, tabs]);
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
            aria-selected={mode === 'list'}
            className={mode === 'list' ? `${styles.modeTab} ${styles.modeTabActive}` : styles.modeTab}
            onClick={() => setMode('list')}
          >
            <Icon name="Web" size="sm" />
            <span>{uiText('browser.home.tabsAndBookmarks')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'settings'}
            data-browser-home-settings-tab="true"
            className={mode === 'settings' ? `${styles.modeTab} ${styles.modeTabActive}` : styles.modeTab}
            onClick={() => setMode('settings')}
          >
            <Icon name="Settings" size="sm" />
            <span>{uiText('browser.home.settings')}</span>
          </button>
        </div>

        {mode === 'list' ? (
          <div className={styles.headerActions}>
            {favorites.homeUrl ? (
              <button
                type="button"
                className={styles.actionBtn}
                title={favorites.homeUrl}
                aria-label={uiText('browser.home.openHome')}
                onClick={() => {
                  if (favorites.homeUrl) onOpenUrl(favorites.homeUrl);
                }}
              >
                <Icon name="Home" size="sm" />
              </button>
            ) : null}
            {activeTab ? (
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
            ) : null}
            <button
              type="button"
              className={styles.actionBtn}
              aria-label={uiText('projects.work.browser.new.tab.a8c312')}
              title={uiText('projects.work.browser.new.tab.a8c312')}
              onClick={onNewTab}
            >
              <Icon name="Plus" size="sm" />
            </button>
          </div>
        ) : null}
      </div>

      <div className={styles.scrollBody}>
        {mode === 'settings' ? (
          <div className={styles.settingsBody} data-browser-home-settings="true">
            <WorkBrowserProfilePanel projectId={projectId} onProfileMutated={onProfileMutated} onReloadTabs={onReloadTabs} onOpenUrl={onOpenUrl} />
          </div>
        ) : (
          <div className={styles.sections}>
            <div className={styles.section} data-browser-home-tabs-section="true">
              <div className={styles.sectionHeader}>
                <span className={styles.sectionTitle}>{uiText('browser.home.openTabs')}</span>
                <span className={styles.sectionCount}>{tabs.length}</span>
              </div>

              {tabs.length === 0 ? (
                <p className={styles.emptyText} role="status">
                  {uiText('browser.home.noTabs')}
                </p>
              ) : (
                <div className={styles.listGroup}>
                  {tabs.map((tab) => {
                    const isCurrent = tab.id === activeTabId;
                    const title = tabDisplayTitle(tab);
                    return (
                      <div key={tab.id} className={styles.tabRowWrap} data-browser-home-open-tab={tab.id} data-active={isCurrent ? 'true' : 'false'}>
                        <button
                          type="button"
                          className={isCurrent ? `${styles.listRow} ${styles.listRowActive}` : styles.listRow}
                          title={tab.url}
                          onClick={() => onSelectTab(tab.id)}
                        >
                          <RowFavicon url={tab.url} faviconUrl={tab.faviconUrl} />
                          <span className={styles.rowBody}>
                            <span className={styles.rowTitle}>{title}</span>
                            <span className={styles.rowUrl}>{tab.url}</span>
                          </span>
                        </button>
                        {tabs.length > 1 ? (
                          <button
                            type="button"
                            className={styles.rowCloseBtn}
                            aria-label={uiText('projects.close.030ba4', {
                              value0: title,
                            })}
                            onClick={(event) => onCloseTab(event, tab.id)}
                          >
                            <Icon name="X" size="sm" />
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {favorites.roots.length > 0 ? (
              <div className={styles.section} data-browser-home-bookmarks-section="true">
                <div className={styles.sectionHeader}>
                  <span className={styles.sectionTitle}>{uiText('browser.home.bookmarks')}</span>
                  <span className={styles.sectionCount}>{bookmarkEntries.length}</span>
                </div>
                <BookmarkListNodes nodes={favorites.roots} onOpenUrl={onOpenUrl} />
              </div>
            ) : null}
          </div>
        )}
      </div>
    </section>
  );
}
