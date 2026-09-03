import { type KeyboardEvent, type PointerEvent as ReactPointerEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { ChatPage } from '@/client/lilka/features/chat/ChatPage';
import { type BrokerArchiveType, BrokerArchiveTypeSwitch } from '../components/BrokerArchiveTypeSwitch';
import { useActiveProject } from '../contexts/ActiveProjectContext';
import { ProjectAgenciesPage } from './ProjectAgenciesPage';
import { WorkspaceChangesView } from './ProjectCodePage';

export type BrokerSection = 'conversations' | 'agencies' | 'archived';

const BROKER_SECTIONS: ContextNavItem[] = [
  { id: 'conversations', label: 'Conversas', icon: 'Chat' },
  { id: 'agencies', label: 'Agências', icon: 'Agency' },
];

const BROKER_FOOTER_SECTIONS: ContextNavItem[] = [{ id: 'archived', label: 'Arquivados', icon: 'Archive' }];
const CHANGES_PANEL_WIDTH_KEY = 'lilka:broker:changesPanelWidth';
const CHANGES_PANEL_MIN_WIDTH = 280;
const CHANGES_PANEL_MAX_VIEWPORT_RATIO = 0.7;

export function clampChangesPanelWidth(value: number, viewportWidth = 1024): number {
  const maxWidth = Math.max(CHANGES_PANEL_MIN_WIDTH, Math.floor(viewportWidth * CHANGES_PANEL_MAX_VIEWPORT_RATIO));
  return Math.min(maxWidth, Math.max(CHANGES_PANEL_MIN_WIDTH, Math.round(value)));
}

function readChangesPanelWidth(): number {
  try {
    return clampChangesPanelWidth(Number(localStorage.getItem(CHANGES_PANEL_WIDTH_KEY)) || 360, window.innerWidth);
  } catch {
    return 360;
  }
}

function ResizableChangesPanel({ projectId }: { projectId: string }) {
  const [width, setWidth] = useState(readChangesPanelWidth);
  const [resizing, setResizing] = useState(false);
  const dragStart = useRef<{ x: number; width: number } | null>(null);

  useEffect(() => {
    if (!resizing) return;
    const handleMove = (event: PointerEvent) => {
      if (!dragStart.current) return;
      setWidth(clampChangesPanelWidth(dragStart.current.width + dragStart.current.x - event.clientX, window.innerWidth));
    };
    const handleUp = () => {
      dragStart.current = null;
      setResizing(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.addEventListener('pointermove', handleMove);
    document.addEventListener('pointerup', handleUp, { once: true });
    return () => {
      document.removeEventListener('pointermove', handleMove);
      document.removeEventListener('pointerup', handleUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [resizing]);

  useEffect(() => {
    const handleWindowResize = () => setWidth((current) => clampChangesPanelWidth(current, window.innerWidth));
    window.addEventListener('resize', handleWindowResize);
    return () => window.removeEventListener('resize', handleWindowResize);
  }, []);

  useEffect(() => {
    if (resizing) return;
    try {
      localStorage.setItem(CHANGES_PANEL_WIDTH_KEY, String(width));
    } catch {
      /* localStorage may be unavailable */
    }
  }, [resizing, width]);

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragStart.current = { x: event.clientX, width };
    setResizing(true);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  };

  const resizeWithKeyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setWidth((current) => clampChangesPanelWidth(current + 16, window.innerWidth));
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      setWidth((current) => clampChangesPanelWidth(current - 16, window.innerWidth));
    }
  };

  return (
    <div
      style={{
        width,
        minWidth: CHANGES_PANEL_MIN_WIDTH,
        maxWidth: '70%',
        flexShrink: 0,
        display: 'flex',
        minHeight: 0,
        position: 'relative',
        borderLeft: '1px solid var(--lk-border)',
        boxShadow: '-1px 0 0 color-mix(in oklab, var(--lk-bg) 55%, transparent)',
      }}
    >
      <WorkspaceChangesView projectId={projectId} />
      {/* biome-ignore lint/a11y/useSemanticElements: Adjustable resize separators need an explicit ARIA role. */}
      <div
        role="separator"
        tabIndex={0}
        aria-label="Redimensionar painel de alterações"
        aria-orientation="vertical"
        aria-valuemin={CHANGES_PANEL_MIN_WIDTH}
        aria-valuemax={Math.max(CHANGES_PANEL_MIN_WIDTH, Math.floor(window.innerWidth * CHANGES_PANEL_MAX_VIEWPORT_RATIO))}
        aria-valuenow={width}
        onPointerDown={startResize}
        onKeyDown={resizeWithKeyboard}
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: -5,
          width: 10,
          zIndex: 5,
          cursor: 'col-resize',
          background: resizing ? 'linear-gradient(to right, transparent 4px, var(--lk-accent) 4px, var(--lk-accent) 6px, transparent 6px)' : 'transparent',
        }}
      />
    </div>
  );
}

function brokerSectionFromLocation(pathname: string, requestedView: string | null): BrokerSection {
  if (pathname.split('/').filter(Boolean)[2] === 'agencies') return 'agencies';
  if (requestedView === 'agencies' || requestedView === 'archived') return requestedView;
  return 'conversations';
}

export function ProjectBrokerPage() {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { scope } = useActiveProject();
  const { codeSidebarHidden, codeSidebarTab, setCodeSidebarHidden } = useWorkspaceChrome();
  const activeSection = brokerSectionFromLocation(location.pathname, searchParams.get('view'));
  const archiveType: BrokerArchiveType = searchParams.get('archive') === 'tasks' ? 'tasks' : 'conversations';
  const hasGitRepositories = (scope?.project.gitRepositories.length ?? 0) > 0;

  useEffect(() => {
    if (scope && !hasGitRepositories) setCodeSidebarHidden(true);
  }, [hasGitRepositories, scope, setCodeSidebarHidden]);

  const sectionItems = useMemo(
    () =>
      BROKER_SECTIONS.map((item) => ({
        ...item,
        count: item.id === 'agencies' ? scope?.linkedAgencies.length : undefined,
      })),
    [scope?.linkedAgencies.length],
  );

  const handleSectionChange = useCallback(
    (id: string) => {
      const nextSection = id as BrokerSection;
      const next = new URLSearchParams(searchParams);
      if (nextSection === 'conversations') next.delete('view');
      else next.set('view', nextSection);
      if (nextSection !== 'archived') next.delete('archive');

      if (nextSection !== 'agencies') {
        next.delete('agency');
        next.delete('task');
      }
      if (nextSection === 'agencies') next.delete('conversation');
      setSearchParams(next, { replace: false });
    },
    [searchParams, setSearchParams],
  );

  const handleArchiveTypeChange = useCallback(
    (nextType: BrokerArchiveType) => {
      const next = new URLSearchParams(searchParams);
      next.set('view', 'archived');
      if (nextType === 'conversations') next.delete('archive');
      else next.set('archive', nextType);
      next.delete('conversation');
      next.delete('task');
      setSearchParams(next, { replace: false });
    },
    [searchParams, setSearchParams],
  );

  if (!scope) return null;

  return (
    <div
      style={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        display: 'flex',
        overflow: 'hidden',
      }}
    >
      <ContextNav
        items={sectionItems}
        footerItems={BROKER_FOOTER_SECTIONS}
        activeId={activeSection}
        onSelect={handleSectionChange}
        ariaLabel="Áreas do Broker"
      />
      <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex' }}>
        {activeSection === 'agencies' || (activeSection === 'archived' && archiveType === 'tasks') ? (
          <ProjectAgenciesPage
            hideContextNav
            archived={activeSection === 'archived'}
            sidebarHeader={activeSection === 'archived' ? <BrokerArchiveTypeSwitch value={archiveType} onChange={handleArchiveTypeChange} /> : undefined}
          />
        ) : (
          <ChatPage
            projectScope={scope}
            hideContextNav
            category={activeSection === 'archived' ? 'archived' : 'all'}
            openInLocalDraft={activeSection === 'conversations'}
            sidebarHeader={activeSection === 'archived' ? <BrokerArchiveTypeSwitch value={archiveType} onChange={handleArchiveTypeChange} /> : undefined}
          />
        )}
      </div>
      {hasGitRepositories && !codeSidebarHidden && codeSidebarTab === 'changes' ? <ResizableChangesPanel projectId={scope.projectId} /> : null}
    </div>
  );
}
