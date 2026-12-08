import { type CSSProperties, type KeyboardEvent, useCallback, useEffect, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { resolveWorkBrowserTabFavicon } from './workBrowserFavicon';
import {
  createWorkBrowserBookmark,
  isWorkBrowserFolderNode,
  readWorkBrowserFavorites,
  type WorkBrowserFavoritesSnapshot,
  type WorkBrowserTreeNode,
  writeWorkBrowserHomeUrl,
} from './workBrowserFavoritesStorage';

const dropdownBaseStyle: CSSProperties = {
  position: 'absolute',
  right: 0,
  width: 320,
  maxWidth: 'calc(100vw - 24px)',
  maxHeight: 320,
  overflowY: 'auto',
  background: 'var(--lk-panel-solid, var(--lk-panel))',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  boxShadow: 'var(--lk-sh-pop, var(--lk-sh-3))',
  zIndex: 'var(--lk-z-dropdown)' as CSSProperties['zIndex'],
  padding: 4,
};

const dropdownPlacementStyle: Record<'up' | 'down', CSSProperties> = {
  up: { bottom: 'calc(100% + 4px)' },
  down: { top: 'calc(100% + 4px)' },
};

const rowStyle: CSSProperties = {
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  gap: 7,
  minHeight: 24,
  padding: '3px 8px',
  border: 0,
  borderRadius: 4,
  background: 'transparent',
  color: 'var(--lk-fg-2)',
  fontSize: 12,
  textAlign: 'left',
  cursor: 'pointer',
  minWidth: 0,
};

const titleStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

function BookmarkFavicon({ url }: { url: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const src = resolveWorkBrowserTabFavicon(url);
  if (!src || failedUrl === src) return <Icon name="Web" size="sm" style={{ flexShrink: 0 }} />;
  return <img src={src} alt="" width={14} height={14} style={{ flexShrink: 0, objectFit: 'contain' }} onError={() => setFailedUrl(src)} />;
}

function FavoriteRows({ nodes, onNavigate }: { nodes: WorkBrowserTreeNode[]; onNavigate: (url: string) => void }) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  return (
    <>
      {nodes.map((node) => {
        if (isWorkBrowserFolderNode(node)) {
          const open = expanded.has(node.id);
          return (
            <div key={node.id}>
              <button
                type="button"
                style={rowStyle}
                aria-expanded={open}
                onClick={() =>
                  setExpanded((current) => {
                    const next = new Set(current);
                    if (next.has(node.id)) next.delete(node.id);
                    else next.add(node.id);
                    return next;
                  })
                }
              >
                <Icon name="Folder" size="sm" style={{ flexShrink: 0 }} />
                <span style={titleStyle}>{node.title}</span>
                <Icon name={open ? 'Chev' : 'ChevR'} size="sm" />
              </button>
              {open ? (
                <div style={{ paddingLeft: 14 }}>
                  <FavoriteRows nodes={node.children} onNavigate={onNavigate} />
                </div>
              ) : null}
            </div>
          );
        }
        return (
          <button key={node.id} type="button" style={rowStyle} onClick={() => onNavigate(node.url)} title={node.url}>
            <BookmarkFavicon url={node.url} />
            <span style={titleStyle}>{node.title}</span>
          </button>
        );
      })}
    </>
  );
}

export function WorkBrowserFavoritesDropdown({
  projectId,
  open,
  currentUrl,
  currentTitle,
  placement = 'up',
  onClose,
  onNavigate,
  onSnapshotChange,
}: {
  projectId: string;
  open: boolean;
  currentUrl: string | null;
  currentTitle: string;
  placement?: 'up' | 'down';
  onClose: () => void;
  onNavigate: (url: string) => void;
  onSnapshotChange: (snapshot: WorkBrowserFavoritesSnapshot) => void;
}) {
  const [snapshot, setSnapshot] = useState(() => readWorkBrowserFavorites(projectId));
  useEffect(() => {
    if (!open) return;
    const next = readWorkBrowserFavorites(projectId);
    setSnapshot(next);
    onSnapshotChange(next);
  }, [open, onSnapshotChange, projectId]);

  const refreshAndClose = useCallback(() => {
    const next = readWorkBrowserFavorites(projectId);
    setSnapshot(next);
    onSnapshotChange(next);
    onClose();
  }, [onClose, onSnapshotChange, projectId]);

  const handleNavigate = useCallback(
    (url: string) => {
      onNavigate(url);
      onClose();
    },
    [onClose, onNavigate],
  );

  const handleAddBookmark = useCallback(() => {
    if (!currentUrl) return;
    createWorkBrowserBookmark(projectId, currentTitle.trim() || currentUrl, currentUrl);
    refreshAndClose();
  }, [currentTitle, currentUrl, projectId, refreshAndClose]);

  const handleSetHome = useCallback(() => {
    if (!currentUrl) return;
    writeWorkBrowserHomeUrl(projectId, currentUrl);
    refreshAndClose();
  }, [currentUrl, projectId, refreshAndClose]);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    },
    [onClose],
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose, open]);

  if (!open) return null;
  return (
    <div
      className="lk-work-browser-favorites-dropdown"
      role="dialog"
      aria-label={uiText('projects.work.browser.favorites.a8c306')}
      style={{ ...dropdownBaseStyle, ...dropdownPlacementStyle[placement] }}
      onKeyDown={handleKeyDown}
    >
      {snapshot.roots.length ? (
        <FavoriteRows key={projectId} nodes={snapshot.roots} onNavigate={handleNavigate} />
      ) : (
        <Text as="div" size={12} tone="muted" style={{ padding: '6px 8px' }}>
          {uiText('projects.work.browser.favorites.empty.a8c307')}
        </Text>
      )}
      <div
        style={{
          borderTop: '1px solid var(--lk-border)',
          marginTop: 4,
          paddingTop: 4,
        }}
      >
        <button type="button" style={rowStyle} disabled={!currentUrl} onClick={handleSetHome}>
          <Icon name="Home" size="sm" />
          {uiText('projects.work.browser.set.home.a8c316')}
        </button>
        <button type="button" style={rowStyle} disabled={!currentUrl} onClick={handleAddBookmark}>
          <Icon name="Star" size="sm" />
          {uiText('projects.work.browser.add.bookmark.a8c30a')}
        </button>
      </div>
    </div>
  );
}
