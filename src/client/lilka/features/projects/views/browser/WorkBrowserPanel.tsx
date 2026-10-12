import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { editorTabAddButtonStyleFor, editorTabStyle } from '@/client/lilka/features/code/components/organisms/CodeEditorArea/editorTabStyles';
import { t as uiText } from '@/client/lilka/i18n';
import { useWorkPanelTabBarDock, WorkPanelTabBarPortal } from '../WorkPanelTabBarPortal';
import { normalizeWorkBrowserUrl, resolveWorkBrowserNavigationResult } from './normalizeWorkBrowserUrl';
import { resolveWorkBrowserTabFavicon } from './workBrowserFavicon';
import { type ElectronWebviewElement, WorkBrowserTabWebview } from './WorkBrowserTabWebview';
import { WorkBrowserToolbar } from './WorkBrowserToolbar';
import { workSidePanelToolbarStyle } from './workSidePanelToolbarStyle';
import {
  createDefaultWorkBrowserTabs,
  createWorkBrowserTab,
  readWorkBrowserTabs,
  type WorkBrowserTab,
  writeWorkBrowserTabs,
} from './workBrowserTabsStorage';

const DEFAULT_START_URL = 'https://www.google.com';

const panelRootStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg)',
};

const webviewHostStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  position: 'relative',
  display: 'flex',
  background: 'var(--lk-bg)',
};

function tabLabel(tab: WorkBrowserTab): string {
  const title = tab.title.trim();
  if (title && title !== tab.url) return title;
  try {
    return new URL(tab.url).hostname;
  } catch {
    return tab.url;
  }
}

export function WorkBrowserPanel({ projectId, visible }: { projectId: string; visible: boolean }) {
  const scopedProjectId = projectId.trim();
  const [tabsSnapshot, setTabsSnapshot] = useState<WorkBrowserTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [urlValue, setUrlValue] = useState('');
  const [favoritesOpen, setFavoritesOpen] = useState(false);
  const bootedProjectRef = useRef<string | null>(null);
  const webviewsRef = useRef(new Map<string, ElectronWebviewElement | null>());

  const activeTab = useMemo(
    () => tabsSnapshot.find((tab) => tab.id === activeTabId) ?? tabsSnapshot[0] ?? null,
    [activeTabId, tabsSnapshot],
  );

  const persistTabs = useCallback(
    (tabs: WorkBrowserTab[], nextActiveTabId: string | null) => {
      writeWorkBrowserTabs(scopedProjectId, { tabs, activeTabId: nextActiveTabId });
    },
    [scopedProjectId],
  );

  const applySnapshot = useCallback(
    (tabs: WorkBrowserTab[], nextActiveTabId: string | null) => {
      setTabsSnapshot(tabs);
      setActiveTabId(nextActiveTabId);
      persistTabs(tabs, nextActiveTabId);
      const active = tabs.find((tab) => tab.id === nextActiveTabId) ?? tabs[0];
      if (active) setUrlValue(active.url);
    },
    [persistTabs],
  );

  const openTab = useCallback(
    (url: string, title?: string, activate = true) => {
      const created = createWorkBrowserTab(url, title);
      if (!created) return null;
      setTabsSnapshot((current) => {
        const next = [...current, created];
        const nextActive = activate ? created.id : (activeTabId ?? created.id);
        persistTabs(next, nextActive);
        if (activate) {
          setActiveTabId(created.id);
          setUrlValue(created.url);
        }
        return next;
      });
      return created;
    },
    [activeTabId, persistTabs],
  );

  const bootTabs = useCallback(() => {
    if (!scopedProjectId || bootedProjectRef.current === scopedProjectId) return;
    bootedProjectRef.current = scopedProjectId;
    const stored = readWorkBrowserTabs(scopedProjectId);
    if (stored.tabs.length > 0) {
      applySnapshot(stored.tabs, stored.activeTabId);
      return;
    }
    const seeded = createDefaultWorkBrowserTabs(scopedProjectId, DEFAULT_START_URL);
    applySnapshot(seeded.tabs, seeded.activeTabId);
  }, [applySnapshot, scopedProjectId]);

  useEffect(() => {
    bootedProjectRef.current = null;
  }, [scopedProjectId]);

  useEffect(() => {
    if (!visible || !scopedProjectId) return;
    let cancelled = false;
    const boot = async () => {
      try {
        await window.electronAPI?.ensureWorkBrowserProfile?.(scopedProjectId);
      } finally {
        if (!cancelled) bootTabs();
      }
    };
    void boot();
    return () => {
      cancelled = true;
    };
  }, [bootTabs, scopedProjectId, visible]);

  useEffect(() => {
    if (visible) return;
    setFavoritesOpen(false);
  }, [visible]);

  const updateTab = useCallback(
    (tabId: string, patch: Partial<Pick<WorkBrowserTab, 'url' | 'title' | 'faviconUrl'>>) => {
      setTabsSnapshot((current) => {
        const next = current.map((tab) => (tab.id === tabId ? { ...tab, ...patch } : tab));
        persistTabs(next, activeTabId);
        return next;
      });
      if (tabId === activeTabId && patch.url) setUrlValue(patch.url);
    },
    [activeTabId, persistTabs],
  );

  const navigateActiveTab = useCallback(
    (rawUrl: string): 'invalid' | 'ok' | 'empty' => {
      const result = resolveWorkBrowserNavigationResult(rawUrl);
      if (!result) return 'empty';
      if (result.kind === 'invalid') return 'invalid';
      if (!activeTab) return 'empty';
      setUrlValue(result.url);
      updateTab(activeTab.id, { url: result.url });
      return 'ok';
    },
    [activeTab, updateTab],
  );

  const handleNewTab = useCallback(() => {
    openTab(DEFAULT_START_URL);
  }, [openTab]);

  const handleCloseTab = useCallback(
    (event: MouseEvent, tabId: string) => {
      event.stopPropagation();
      setTabsSnapshot((current) => {
        if (current.length <= 1) return current;
        const index = current.findIndex((tab) => tab.id === tabId);
        if (index === -1) return current;
        const next = current.filter((tab) => tab.id !== tabId);
        const nextActive =
          activeTabId === tabId ? (next[Math.max(0, index - 1)]?.id ?? next[0]?.id ?? null) : activeTabId;
        setActiveTabId(nextActive);
        persistTabs(next, nextActive);
        const active = next.find((tab) => tab.id === nextActive);
        if (active) setUrlValue(active.url);
        webviewsRef.current.delete(tabId);
        return next;
      });
    },
    [activeTabId, persistTabs],
  );

  const syncTabRegistry = useCallback(
    (tabId: string, activeOverride?: boolean) => {
      const tab = tabsSnapshot.find((entry) => entry.id === tabId);
      const webview = webviewsRef.current.get(tabId);
      const webContentsId = webview?.getWebContentsId?.();
      if (!tab || !webContentsId || !scopedProjectId) return;
      void window.electronAPI?.registerWorkBrowserTab?.({
        projectId: scopedProjectId,
        tabId,
        webContentsId,
        url: tab.url,
        title: tab.title || tab.url,
        active: activeOverride ?? activeTabId === tabId,
      });
    },
    [activeTabId, scopedProjectId, tabsSnapshot],
  );

  const handleSelectTab = useCallback(
    (tabId: string) => {
      setActiveTabId(tabId);
      persistTabs(tabsSnapshot, tabId);
      const tab = tabsSnapshot.find((entry) => entry.id === tabId);
      if (tab) setUrlValue(tab.url);
      syncTabRegistry(tabId, true);
      for (const entry of tabsSnapshot) {
        if (entry.id !== tabId) syncTabRegistry(entry.id, false);
      }
    },
    [persistTabs, syncTabRegistry, tabsSnapshot],
  );

  const handleTabKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>, tabId: string) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        handleSelectTab(tabId);
      }
    },
    [handleSelectTab],
  );

  const handleWebviewReady = useCallback(
    (tabId: string, webview: ElectronWebviewElement | null) => {
      if (webview) {
        webviewsRef.current.set(tabId, webview);
        syncTabRegistry(tabId);
      } else {
        webviewsRef.current.delete(tabId);
        if (scopedProjectId) void window.electronAPI?.unregisterWorkBrowserTab?.({ projectId: scopedProjectId, tabId });
      }
    },
    [scopedProjectId, syncTabRegistry],
  );

  const handleGuestDomReady = useCallback(
    (tabId: string) => {
      syncTabRegistry(tabId);
    },
    [syncTabRegistry],
  );

  const handleUrlChange = useCallback(
    (tabId: string, url: string) => {
      setTabsSnapshot((current) => {
        const previous = current.find((tab) => tab.id === tabId);
        const faviconUrl = previous?.url === url ? previous.faviconUrl : undefined;
        const next = current.map((tab) => (tab.id === tabId ? { ...tab, url, faviconUrl } : tab));
        persistTabs(next, activeTabId);
        return next;
      });
      if (tabId === activeTabId) setUrlValue(url);
    },
    [activeTabId, persistTabs],
  );

  const handleTitleChange = useCallback(
    (tabId: string, title: string) => {
      updateTab(tabId, { title });
    },
    [updateTab],
  );

  const handleFaviconChange = useCallback(
    (tabId: string, faviconUrl: string) => {
      updateTab(tabId, { faviconUrl });
    },
    [updateTab],
  );

  useEffect(() => {
    if (!activeTab) return;
    setUrlValue(activeTab.url);
  }, [activeTab?.id, activeTab?.url]);

  useEffect(() => {
    if (!visible || !scopedProjectId) return;
    const unsubscribe = window.electronAPI?.onWorkBrowserOpenUrl?.((payload) => {
      if (payload.projectId !== scopedProjectId) return;
      if (payload.openInNewTab) openTab(payload.url);
      else navigateActiveTab(payload.url);
    });
    return () => unsubscribe?.();
  }, [navigateActiveTab, openTab, scopedProjectId, visible]);

  useEffect(() => {
    if (!scopedProjectId) return;
    const offOpen = window.electronAPI?.onWorkBrowserAgentOpenTab?.((payload) => {
      if (payload.projectId !== scopedProjectId) return;
      openTab(payload.url, undefined, payload.activate !== false);
    });
    const offFocus = window.electronAPI?.onWorkBrowserAgentFocusTab?.((payload) => {
      if (payload.projectId !== scopedProjectId) return;
      handleSelectTab(payload.tabId);
    });
    return () => {
      offOpen?.();
      offFocus?.();
    };
  }, [handleSelectTab, openTab, scopedProjectId]);

  const { docked: tabsDocked } = useWorkPanelTabBarDock('browser', visible);

  if (!scopedProjectId) {
    return (
      <section style={panelRootStyle} aria-hidden={!visible}>
        <p role="status" style={{ padding: 16, fontSize: 12, color: 'var(--lk-fg-3)' }}>
          {uiText('projects.work.browser.requires.project.a8c310')}
        </p>
      </section>
    );
  }

  return (
    <section style={panelRootStyle} data-work-surface="browser" aria-hidden={!visible}>
      <WorkPanelTabBarPortal dockView="browser" dockActive={visible} ariaLabel={uiText('projects.work.browser.tabs.a8c311')}>
        {tabsSnapshot.map((tab) => {
          const selected = activeTab?.id === tab.id;
          const label = tabLabel(tab);
          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={selected}
              tabIndex={visible ? 0 : -1}
              title={label}
              onClick={() => handleSelectTab(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, tab.id)}
              style={editorTabStyle(selected, false, tabsDocked)}
            >
              <WorkBrowserTabFavicon pageUrl={tab.url} faviconUrl={tab.faviconUrl} />
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
              {tabsSnapshot.length > 1 ? (
                <button
                  type="button"
                  aria-label={uiText('projects.close.030ba4', { value0: label })}
                  onClick={(event) => handleCloseTab(event, tab.id)}
                  style={{
                    marginLeft: 2,
                    display: 'grid',
                    placeItems: 'center',
                    width: 14,
                    height: 14,
                    border: 0,
                    background: 'transparent',
                    color: 'var(--lk-fg-4)',
                    cursor: 'pointer',
                    borderRadius: 3,
                    flexShrink: 0,
                  }}
                >
                  <Icon name="X" size="sm" style={{ width: 10, height: 10 }} />
                </button>
              ) : null}
            </div>
          );
        })}
        <button
          type="button"
          aria-label={uiText('projects.work.browser.new.tab.a8c312')}
          title={uiText('projects.work.browser.new.tab.a8c312')}
          onClick={handleNewTab}
          style={editorTabAddButtonStyleFor(tabsDocked)}
        >
          <Icon name="Plus" size="sm" style={{ width: 14, height: 14 }} />
        </button>
      </WorkPanelTabBarPortal>
      <div style={webviewHostStyle}>
        {tabsSnapshot.map((tab) => (
          <WorkBrowserTabWebview
            key={tab.id}
            projectId={scopedProjectId}
            tabId={tab.id}
            active={activeTab?.id === tab.id}
            url={tab.url}
            onUrlChange={handleUrlChange}
            onTitleChange={handleTitleChange}
            onFaviconChange={handleFaviconChange}
            onWebviewReady={handleWebviewReady}
            onGuestDomReady={handleGuestDomReady}
          />
        ))}
      </div>
      <div style={workSidePanelToolbarStyle} role="toolbar" aria-label={uiText('projects.work.browser.toolbar.a8c30d')}>
        <WorkBrowserToolbar
          projectId={scopedProjectId}
          urlValue={urlValue}
          pageTitle={activeTab?.title ?? ''}
          favoritesOpen={favoritesOpen}
          tabUrls={tabsSnapshot.map((tab) => tab.url)}
          currentPageUrl={activeTab ? normalizeWorkBrowserUrl(activeTab.url) : null}
          onFavoritesOpenChange={setFavoritesOpen}
          onUrlValueChange={setUrlValue}
          onNavigate={navigateActiveTab}
        />
      </div>
    </section>
  );
}

const tabFaviconStyle: CSSProperties = {
  width: 12,
  height: 12,
  flexShrink: 0,
  borderRadius: 2,
  objectFit: 'contain',
};

function WorkBrowserTabFavicon({ pageUrl, faviconUrl }: { pageUrl: string; faviconUrl?: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = resolveWorkBrowserTabFavicon(pageUrl, faviconUrl);
  if (!src || failedSrc === src) {
    return <Icon name="Web" size="sm" style={{ width: 12, height: 12, flexShrink: 0, color: 'var(--lk-fg-4)' }} />;
  }
  return <img key={src} src={src} alt="" width={12} height={12} style={tabFaviconStyle} onError={() => setFailedSrc(src)} />;
}
