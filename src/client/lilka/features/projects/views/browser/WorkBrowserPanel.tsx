import { type CSSProperties, type MouseEvent, type KeyboardEvent as ReactKeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { SidebarSlide } from '@/client/lilka/components/molecules/SidebarSlide';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import {
  editorPinnedTabStyle,
  editorTabAddButtonStyleFor,
  editorTabStyle,
} from '@/client/lilka/features/code/components/organisms/CodeEditorArea/editorTabStyles';
import { t as uiText } from '@/client/lilka/i18n';
import { ResizableWorkSidePanel } from '../ResizableWorkSidePanel';
import { useWorkPanelTabBarDock, WorkPanelTabBarPortal } from '../WorkPanelTabBarPortal';
import { WorkSidePanelFooter } from '../WorkSidePanelFooter';
import { resolveWorkBrowserNavigationResult } from './normalizeWorkBrowserUrl';
import { useWorkBrowserAgentActivity } from './useWorkBrowserAgentActivity';
import { type WorkBrowserAutofillAnchor, WorkBrowserAutofillDropdown } from './WorkBrowserAutofillDropdown';
import { WorkBrowserCollabBanner } from './WorkBrowserCollabBanner';
import { WorkBrowserHomeView } from './WorkBrowserHomeView';
import { type ElectronWebviewElement, WorkBrowserTabWebview } from './WorkBrowserTabWebview';
import { WorkBrowserToolbar } from './WorkBrowserToolbar';
import { resolveWorkBrowserTabFavicon } from './workBrowserFavicon';
import { type GuestProtection, guestProtectionReason, residentGuestIds } from './workBrowserGuestBudget';
import { createWorkBrowserTab, readWorkBrowserTabs, type WorkBrowserTab, writeWorkBrowserTabs } from './workBrowserTabsStorage';

/** Width persistence key for the inverted-laterality Browser surface right panel (Fase 4). */
const BROWSER_SURFACE_PANEL_WIDTH_KEY = 'lilka:work:browserSurfacePanelWidth';

/**
 * Layout mode for {@link WorkBrowserPanel}.
 *
 * - `stacked` (default): webview on top with the navigation/favorites toolbar
 *   docked to the bottom. Used when the browser is a right-panel accessory of
 *   another surface (Files/Review).
 * - `surface`: inverted laterality (Fase 4). The webview + tabs own the centre
 *   while the navigation/favorites controls own the right panel.
 */
export type WorkBrowserPanelLayout = 'stacked' | 'surface';

const panelRootStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg)',
};

const surfaceCentreStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg)',
};

const surfaceControlsStyle: CSSProperties = {
  flex: 1,
  width: '100%',
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'transparent',
  padding: 8,
  gap: 8,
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

export function WorkBrowserPanel({
  projectId,
  visible,
  layout = 'stacked',
  homeResetKey,
}: {
  projectId: string;
  visible: boolean;
  layout?: WorkBrowserPanelLayout;
  homeResetKey?: number;
}) {
  const scopedProjectId = projectId.trim();
  const [tabsSnapshot, setTabsSnapshot] = useState<WorkBrowserTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [showHomeView, setShowHomeView] = useState(false);
  const [urlValue, setUrlValue] = useState('');
  const [historyRevision, setHistoryRevision] = useState(0);
  const [pendingClose, setPendingClose] = useState<{
    tabId: string;
    protection: string;
  } | null>(null);
  const bootedProjectRef = useRef<string | null>(null);
  const webviewsRef = useRef(new Map<string, ElectronWebviewElement | null>());
  const [agentHighlightTabId, setAgentHighlightTabId] = useState<string | null>(null);
  const agentHighlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [activeCollab, setActiveCollab] = useState<import('@/client/lilka/electron/work-browser-collab').PublicCollabState | null>(null);
  const [collabResolving, setCollabResolving] = useState(false);
  const [autofillAnchor, setAutofillAnchor] = useState<WorkBrowserAutofillAnchor | null>(null);

  const tabsCountRef = useRef(tabsSnapshot.length);
  tabsCountRef.current = tabsSnapshot.length;

  useEffect(() => {
    if (homeResetKey === undefined || homeResetKey === 0) return;
    setShowHomeView((current) => !(current && tabsCountRef.current > 0));
  }, [homeResetKey]);

  const [guestProtection, setGuestProtection] = useState<Map<string, GuestProtection>>(new Map());
  const [residentIds, setResidentIds] = useState<string[]>([]);
  useEffect(() => {
    setResidentIds((previous) => {
      const next = residentGuestIds(previous, activeTabId, new Set(tabsSnapshot.map((tab) => tab.id)), guestProtection);
      return next.length === previous.length && next.every((id, i) => id === previous[i]) ? previous : next;
    });
  }, [activeTabId, tabsSnapshot, guestProtection]);
  useEffect(() => {
    const accept = (state: import('@/client/lilka/electron/work-browser-guest-lifecycle').WorkBrowserGuestProtection) => {
      for (const [tabId, guest] of webviewsRef.current) {
        try {
          if (guest?.getWebContentsId?.() !== state.webContentsId) continue;
          setGuestProtection((previous) => ((previous.get(tabId)?.revision ?? -1) > state.revision ? previous : new Map(previous).set(tabId, state)));
        } catch {
          /* Guest detached; no authority to discard. */
        }
      }
    };
    return window.electronAPI?.onWorkBrowserGuestProtection?.(accept);
  }, []);

  const activeTab = useMemo(() => tabsSnapshot.find((tab) => tab.id === activeTabId) ?? tabsSnapshot[0] ?? null, [activeTabId, tabsSnapshot]);
  const showingBookmarksView = showHomeView || tabsSnapshot.length === 0;

  useEffect(() => {
    if (!visible || showingBookmarksView) setAutofillAnchor(null);
  }, [showingBookmarksView, visible]);

  const persistTabs = useCallback(
    (tabs: WorkBrowserTab[], nextActiveTabId: string | null) => {
      writeWorkBrowserTabs(scopedProjectId, {
        tabs,
        activeTabId: nextActiveTabId,
      });
    },
    [scopedProjectId],
  );

  const applySnapshot = useCallback(
    (tabs: WorkBrowserTab[], nextActiveTabId: string | null) => {
      setTabsSnapshot(tabs);
      setActiveTabId(nextActiveTabId);
      persistTabs(tabs, nextActiveTabId);
      const active = tabs.find((tab) => tab.id === nextActiveTabId) ?? tabs[0];
      setUrlValue(active ? active.url : '');
    },
    [persistTabs],
  );

  const openTab = useCallback(
    (url: string, title?: string, activate = true, explicitId?: string) => {
      const created = createWorkBrowserTab(url, title, explicitId);
      if (!created) return null;
      setTabsSnapshot((current) => {
        if (current.some((tab) => tab.id === created.id)) {
          if (activate) {
            setActiveTabId(created.id);
            setShowHomeView(false);
            setUrlValue(created.url);
          }
          return current;
        }
        const next = [...current, created];
        const nextActive = activate ? created.id : (activeTabId ?? created.id);
        persistTabs(next, nextActive);
        if (activate) {
          setActiveTabId(created.id);
          setShowHomeView(false);
          setUrlValue(created.url);
        }
        return next;
      });
      return created;
    },
    [activeTabId, persistTabs],
  );

  useWorkBrowserAgentActivity(
    scopedProjectId,
    useCallback((activity) => {
      if (!activity.tabId?.trim()) return;
      const tabId = activity.tabId.trim();
      setAgentHighlightTabId(tabId);
      if (agentHighlightTimerRef.current) clearTimeout(agentHighlightTimerRef.current);
      agentHighlightTimerRef.current = setTimeout(() => setAgentHighlightTabId(null), 3000);
    }, []),
  );

  useEffect(
    () => () => {
      if (agentHighlightTimerRef.current) clearTimeout(agentHighlightTimerRef.current);
    },
    [],
  );

  const bootTabs = useCallback(() => {
    if (!scopedProjectId || bootedProjectRef.current === scopedProjectId) return;
    bootedProjectRef.current = scopedProjectId;
    const stored = readWorkBrowserTabs(scopedProjectId);
    applySnapshot(stored.tabs, stored.activeTabId);
    setShowHomeView(stored.tabs.length === 0);
  }, [applySnapshot, scopedProjectId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset the boot guard when the project scope changes; the effect only mutates a ref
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

  const updateTab = useCallback(
    (tabId: string, patch: Partial<Pick<WorkBrowserTab, 'url' | 'title' | 'faviconUrl'>>) => {
      setTabsSnapshot((current) => {
        const next = current.map((tab) => (tab.id === tabId ? { ...tab, ...patch } : tab));
        persistTabs(next, activeTabId);
        return next;
      });
      if (tabId === activeTabId && !showingBookmarksView && patch.url) setUrlValue(patch.url);
    },
    [activeTabId, persistTabs, showingBookmarksView],
  );

  const navigateActiveTab = useCallback(
    (rawUrl: string): 'invalid' | 'ok' | 'empty' => {
      const result = resolveWorkBrowserNavigationResult(rawUrl);
      if (!result) return 'empty';
      if (result.kind === 'invalid') return 'invalid';
      if (!activeTab || showingBookmarksView) {
        openTab(result.url, undefined, true);
        return 'ok';
      }
      setUrlValue(result.url);
      setShowHomeView(false);
      updateTab(activeTab.id, { url: result.url });
      return 'ok';
    },
    [activeTab, openTab, showingBookmarksView, updateTab],
  );

  const handleNewTab = useCallback(() => {
    setShowHomeView(true);
    setUrlValue('');
  }, []);

  const handleOpenBookmark = useCallback(
    (url: string, title?: string) => {
      openTab(url, title, true);
    },
    [openTab],
  );

  const closeTab = useCallback(
    (tabId: string) => {
      setTabsSnapshot((current) => {
        const index = current.findIndex((tab) => tab.id === tabId);
        if (index === -1) return current;
        const next = current.filter((tab) => tab.id !== tabId);
        const nextActive = next.length === 0 ? null : activeTabId === tabId ? (next[Math.max(0, index - 1)]?.id ?? next[0]?.id ?? null) : activeTabId;
        setActiveTabId(nextActive);
        persistTabs(next, nextActive);
        const active = next.find((tab) => tab.id === nextActive);
        if (active) {
          if (!showHomeView) setUrlValue(active.url);
        } else {
          setUrlValue('');
          setShowHomeView(true);
        }
        webviewsRef.current.delete(tabId);
        return next;
      });
    },
    [activeTabId, persistTabs, showHomeView],
  );

  const handleCloseTab = useCallback(
    (event: MouseEvent, tabId: string) => {
      event.stopPropagation();
      const protection = guestProtectionReason(guestProtection.get(tabId));
      if (residentIds.includes(tabId) && protection) {
        setPendingClose({ tabId, protection });
        return;
      }
      closeTab(tabId);
    },
    [closeTab, guestProtection, residentIds],
  );

  const syncTabRegistry = useCallback(
    (tabId: string, activeOverride?: boolean) => {
      const tab = tabsSnapshot.find((entry) => entry.id === tabId);
      const webview = webviewsRef.current.get(tabId);
      let webContentsId: number | undefined;
      try {
        webContentsId = webview?.getWebContentsId?.();
      } catch {
        // A guest can still be attaching, navigating, or detached during tab changes.
        // dom-ready will retry registration once Electron exposes its guest API.
        return;
      }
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
      setShowHomeView(false);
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

  const handleOpenHomeView = useCallback(() => {
    setShowHomeView(true);
    setUrlValue('');
  }, []);

  const handleHomeTabKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        handleOpenHomeView();
      }
    },
    [handleOpenHomeView],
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
      setGuestProtection((previous) => {
        if (!previous.has(tabId)) return previous;
        const next = new Map(previous);
        next.delete(tabId);
        return next;
      });
      if (webview) {
        webviewsRef.current.set(tabId, webview);
      } else {
        webviewsRef.current.delete(tabId);
        if (scopedProjectId)
          void window.electronAPI?.unregisterWorkBrowserTab?.({
            projectId: scopedProjectId,
            tabId,
          });
      }
    },
    [scopedProjectId],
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
      if (tabId === activeTabId && !showingBookmarksView) setUrlValue(url);
      if (scopedProjectId) {
        void window.electronAPI?.updateWorkBrowserTab?.({
          projectId: scopedProjectId,
          tabId,
          url,
        });
      }
    },
    [activeTabId, persistTabs, scopedProjectId, showingBookmarksView],
  );

  const handleTitleChange = useCallback(
    (tabId: string, title: string) => {
      updateTab(tabId, { title });
      if (scopedProjectId) {
        void window.electronAPI?.updateWorkBrowserTab?.({
          projectId: scopedProjectId,
          tabId,
          title,
        });
      }
    },
    [scopedProjectId, updateTab],
  );

  const handleFaviconChange = useCallback(
    (tabId: string, faviconUrl: string) => {
      updateTab(tabId, { faviconUrl });
    },
    [updateTab],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the tab's id, url, and view mode only so an object identity change cannot clobber in-progress URL edits
  useEffect(() => {
    if (showingBookmarksView || !activeTab) return;
    setUrlValue(activeTab.url);
  }, [activeTab?.id, activeTab?.url, showingBookmarksView]);

  useEffect(() => {
    if (!visible || !scopedProjectId) return;
    const unsubscribe = window.electronAPI?.onWorkBrowserOpenUrl?.((payload) => {
      if (payload.projectId !== scopedProjectId) return;
      if (payload.openInNewTab) openTab(payload.url);
      else navigateActiveTab(payload.url);
    });
    return () => unsubscribe?.();
  }, [navigateActiveTab, openTab, scopedProjectId, visible]);

  const handleGoBack = useCallback(() => {
    if (showingBookmarksView) return;
    const webview = activeTab ? webviewsRef.current.get(activeTab.id) : null;
    try {
      if (webview?.canGoBack?.()) webview.goBack?.();
    } catch {
      /* guest may not be ready */
    }
  }, [activeTab, showingBookmarksView]);

  const handleGoForward = useCallback(() => {
    if (showingBookmarksView) return;
    const webview = activeTab ? webviewsRef.current.get(activeTab.id) : null;
    try {
      if (webview?.canGoForward?.()) webview.goForward?.();
    } catch {
      /* guest may not be ready */
    }
  }, [activeTab, showingBookmarksView]);

  const handleReloadActiveTab = useCallback(() => {
    if (showingBookmarksView) return;
    const webview = activeTab ? webviewsRef.current.get(activeTab.id) : null;
    try {
      webview?.reload?.();
    } catch {
      /* guest may not be ready */
    }
  }, [activeTab, showingBookmarksView]);

  const handleReloadAllTabs = useCallback(() => {
    for (const webview of webviewsRef.current.values()) {
      try {
        webview?.reload?.();
      } catch {
        /* ignore detached guests */
      }
    }
  }, []);

  useEffect(() => {
    if (!scopedProjectId) {
      setActiveCollab(null);
      return;
    }
    let cancelled = false;
    void window.electronAPI
      ?.getWorkBrowserCollabStatus?.(scopedProjectId)
      .then((collab) => {
        if (!cancelled) setActiveCollab(collab ?? null);
      })
      .catch(() => undefined);

    const offCollab = window.electronAPI?.onWorkBrowserCollabState?.((payload) => {
      if (payload.projectId !== scopedProjectId) return;
      setCollabResolving(false);
      setActiveCollab(payload.collab);
      if (payload.collab) {
        setShowHomeView(false);
        if (payload.collab.tabId) setActiveTabId(payload.collab.tabId);
      }
    });
    return () => {
      cancelled = true;
      offCollab?.();
    };
  }, [scopedProjectId]);

  const handleResolveCollab = useCallback(
    (resolution: 'resumed' | 'completed' | 'cancelled') => {
      if (!activeCollab || !scopedProjectId) return;
      setCollabResolving(true);
      void window.electronAPI
        ?.resolveWorkBrowserCollab?.({
          projectId: scopedProjectId,
          collabId: activeCollab.collabId,
          resolution,
        })
        .finally(() => setCollabResolving(false));
    },
    [activeCollab, scopedProjectId],
  );

  useEffect(() => {
    if (!scopedProjectId) return;
    const offOpen = window.electronAPI?.onWorkBrowserAgentOpenTab?.((payload) => {
      if (payload.projectId !== scopedProjectId) return;
      openTab(payload.url, undefined, payload.activate !== false, payload.tabId);
    });
    const offFocus = window.electronAPI?.onWorkBrowserAgentFocusTab?.((payload) => {
      if (payload.projectId !== scopedProjectId) return;
      handleSelectTab(payload.tabId);
    });
    const offClose = window.electronAPI?.onWorkBrowserAgentCloseTab?.((payload) => {
      if (payload.projectId !== scopedProjectId) return;
      closeTab(payload.tabId);
    });
    const offEnsure = window.electronAPI?.onWorkBrowserAgentEnsurePanel?.((payload) => {
      if (payload.projectId !== scopedProjectId) return;
      void (async () => {
        try {
          await window.electronAPI?.ensureWorkBrowserProfile?.(scopedProjectId);
        } finally {
          bootTabs();
          if (payload.url) openTab(payload.url, undefined, true);
        }
      })();
    });
    return () => {
      offOpen?.();
      offFocus?.();
      offClose?.();
      offEnsure?.();
    };
  }, [bootTabs, closeTab, handleSelectTab, openTab, scopedProjectId]);

  const { docked: tabsDocked } = useWorkPanelTabBarDock('browser', visible);

  if (!scopedProjectId) {
    if (layout === 'surface') {
      return (
        <>
          <Stack className="lk-work-layout__workspace" style={{ minWidth: 0, minHeight: 0 }}>
            <section style={surfaceCentreStyle} data-work-surface="browser" aria-hidden={!visible}>
              <Text as="p" role="status" size={12} tone="muted" style={{ padding: 16 }}>
                {uiText('projects.work.browser.requires.project.a8c310')}
              </Text>
            </section>
          </Stack>
          <SidebarSlide hidden={false} side="right" fluidWidth>
            <ResizableWorkSidePanel resizeAriaLabel={uiText('projects.resize.changes.panel.370dd6')} storageKey={BROWSER_SURFACE_PANEL_WIDTH_KEY}>
              <aside style={surfaceControlsStyle} aria-label={uiText('projects.work.browser.toolbar.a8c30d')} />
            </ResizableWorkSidePanel>
          </SidebarSlide>
        </>
      );
    }
    return (
      <section style={panelRootStyle} aria-hidden={!visible}>
        <Text as="p" role="status" size={12} tone="muted" style={{ padding: 16 }}>
          {uiText('projects.work.browser.requires.project.a8c310')}
        </Text>
      </section>
    );
  }

  const pinnedHomeTab = (
    <div
      role="tab"
      aria-selected={showingBookmarksView}
      tabIndex={visible ? 0 : -1}
      title={uiText('components.browser.d4fd11')}
      aria-label={uiText('components.browser.d4fd11')}
      data-browser-home-tab="true"
      className="lk-browser-tab lk-browser-tab--pinned"
      onClick={handleOpenHomeView}
      onKeyDown={handleHomeTabKeyDown}
      style={editorPinnedTabStyle(showingBookmarksView, tabsDocked)}
    >
      <Icon name="Web" size="sm" style={{ color: showingBookmarksView ? 'var(--lk-accent)' : 'var(--lk-fg-3)' }} />
    </div>
  );

  const tabBar = (
    <WorkPanelTabBarPortal dockView="browser" dockActive={visible} ariaLabel={uiText('projects.work.browser.tabs.a8c311')} pinnedTab={pinnedHomeTab}>
      {tabsSnapshot.map((tab) => {
        const selected = !showingBookmarksView && activeTab?.id === tab.id;
        const agentActive = agentHighlightTabId === tab.id;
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
            className={`lk-browser-tab${agentActive ? ' lk-work-browser-tab-agent-active' : ''}`}
            style={editorTabStyle(selected, false, tabsDocked)}
          >
            <WorkBrowserTabFavicon pageUrl={tab.url} faviconUrl={tab.faviconUrl} />
            <span
              style={{
                flex: 1,
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {label}
            </span>
            <button
              type="button"
              className="lk-browser-tab__close"
              aria-label={uiText('projects.close.030ba4', { value0: label })}
              onClick={(event) => handleCloseTab(event, tab.id)}
              style={{
                marginLeft: 2,
                display: 'grid',
                placeItems: 'center',
                width: 16,
                height: 16,
                border: 0,
                background: 'transparent',
                color: 'var(--lk-fg-4)',
                cursor: 'pointer',
                borderRadius: 4,
                flexShrink: 0,
              }}
            >
              <Icon name="X" size="sm" style={{ width: 10, height: 10 }} />
            </button>
          </div>
        );
      })}
      <button
        type="button"
        className="lk-browser-tab__add"
        aria-label={uiText('projects.work.browser.new.tab.a8c312')}
        title={uiText('projects.work.browser.new.tab.a8c312')}
        onClick={handleNewTab}
        style={editorTabAddButtonStyleFor(tabsDocked)}
      >
        <Icon name="Plus" size="sm" style={{ width: 14, height: 14 }} />
      </button>
    </WorkPanelTabBarPortal>
  );

  const webviewHost = (
    <div style={{ ...webviewHostStyle, display: showingBookmarksView ? 'none' : 'flex' }}>
      {tabsSnapshot
        .filter((tab) => residentIds.includes(tab.id))
        .map((tab) => (
          <WorkBrowserTabWebview
            key={tab.id}
            projectId={scopedProjectId}
            protectionReason={guestProtectionReason(guestProtection.get(tab.id))}
            tabId={tab.id}
            active={!showingBookmarksView && activeTab?.id === tab.id}
            url={tab.url}
            onUrlChange={handleUrlChange}
            onTitleChange={handleTitleChange}
            onFaviconChange={handleFaviconChange}
            onWebviewReady={handleWebviewReady}
            onProtectionSnapshot={(state) =>
              setGuestProtection((previous) => ((previous.get(tab.id)?.revision ?? -1) > state.revision ? previous : new Map(previous).set(tab.id, state)))
            }
            onGuestDomReady={handleGuestDomReady}
            onAutofillFocus={setAutofillAnchor}
          />
        ))}
    </div>
  );

  const collabBanner = activeCollab ? (
    <WorkBrowserCollabBanner
      collab={activeCollab}
      busy={collabResolving}
      onPrimaryAction={() => handleResolveCollab(activeCollab.mode === 'demonstrate' ? 'completed' : 'resumed')}
      onCancel={() => handleResolveCollab('cancelled')}
    />
  ) : null;

  const homeView = showingBookmarksView ? (
    <WorkBrowserHomeView
      projectId={scopedProjectId}
      activeTab={activeTab}
      onOpenBookmark={handleOpenBookmark}
      onProfileMutated={() => setHistoryRevision((rev) => rev + 1)}
      onReloadTabs={handleReloadAllTabs}
    />
  ) : null;

  const toolbar = (
    <WorkBrowserToolbar
      projectId={scopedProjectId}
      urlValue={urlValue}
      tabUrls={tabsSnapshot.map((tab) => tab.url)}
      historyRevision={historyRevision}
      onUrlValueChange={setUrlValue}
      onNavigate={navigateActiveTab}
      onGoBack={handleGoBack}
      onGoForward={handleGoForward}
      onReload={handleReloadActiveTab}
    />
  );

  const closeConfirm = (
    <ConfirmDialog
      isOpen={pendingClose !== null}
      title={uiText('components.close.7b2006')}
      message={
        pendingClose
          ? uiText('projects.work.browser.close.protected', {
              value0: pendingClose.protection,
            })
          : ''
      }
      confirmLabel={uiText('components.close.7b2006')}
      onConfirm={() => {
        const pending = pendingClose;
        setPendingClose(null);
        if (pending) closeTab(pending.tabId);
      }}
      onCancel={() => setPendingClose(null)}
    />
  );

  const autofillOverlay =
    visible && !showingBookmarksView && autofillAnchor && autofillAnchor.tabId === activeTab?.id ? (
      <WorkBrowserAutofillDropdown projectId={scopedProjectId} anchor={autofillAnchor} onDismiss={() => setAutofillAnchor(null)} />
    ) : null;

  if (layout === 'surface') {
    // Fase 4 (inverted laterality): the webview + tabs are the central
    // protagonist; the navigation controls own the right panel.
    return (
      <>
        <Stack className="lk-work-layout__workspace" style={{ minWidth: 0, minHeight: 0 }}>
          <section style={surfaceCentreStyle} data-work-surface="browser" aria-hidden={!visible}>
            {tabBar}
            {collabBanner}
            {homeView}
            {webviewHost}
          </section>
        </Stack>
        <SidebarSlide hidden={false} side="right" fluidWidth>
          <ResizableWorkSidePanel resizeAriaLabel={uiText('projects.resize.changes.panel.370dd6')} storageKey={BROWSER_SURFACE_PANEL_WIDTH_KEY}>
            <aside
              className="lk-work-side-panel-surface"
              style={surfaceControlsStyle}
              role="toolbar"
              aria-label={uiText('projects.work.browser.toolbar.a8c30d')}
            >
              {toolbar}
            </aside>
          </ResizableWorkSidePanel>
        </SidebarSlide>
        {autofillOverlay}
        {closeConfirm}
      </>
    );
  }

  return (
    <section style={panelRootStyle} data-work-surface="browser" aria-hidden={!visible}>
      {tabBar}
      {collabBanner}
      {homeView}
      {webviewHost}
      <WorkSidePanelFooter role="toolbar" ariaLabel={uiText('projects.work.browser.toolbar.a8c30d')}>
        {toolbar}
      </WorkSidePanelFooter>
      {autofillOverlay}
      {closeConfirm}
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
    return (
      <Icon
        name="Web"
        size="sm"
        style={{
          width: 12,
          height: 12,
          flexShrink: 0,
          color: 'var(--lk-fg-4)',
        }}
      />
    );
  }
  return <img key={src} src={src} alt="" width={12} height={12} style={tabFaviconStyle} onError={() => setFailedSrc(src)} />;
}
