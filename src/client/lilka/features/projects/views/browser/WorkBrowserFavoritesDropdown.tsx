import { type CSSProperties, type FormEvent, type KeyboardEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle as sharedInputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { t as uiText } from '@/client/lilka/i18n';
import {
  createWorkBrowserBookmark,
  createWorkBrowserFolder,
  deleteWorkBrowserNode,
  isWorkBrowserBookmarkNode,
  isWorkBrowserFolderNode,
  readWorkBrowserFavorites,
  type WorkBrowserFavoritesSnapshot,
  type WorkBrowserTreeNode,
  writeWorkBrowserHomeUrl,
} from './workBrowserFavoritesStorage';

const dropdownStyle: CSSProperties = {
  position: 'absolute',
  left: 0,
  right: 0,
  bottom: 'calc(100% + 4px)',
  maxHeight: 280,
  overflowY: 'auto',
  background: 'var(--lk-panel-solid, var(--lk-panel))',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  boxShadow: 'var(--lk-sh-pop, var(--lk-sh-3))',
  zIndex: 12,
  padding: 4,
  WebkitBackdropFilter: 'none',
  backdropFilter: 'none',
};

const rowButtonStyle: CSSProperties = {
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  padding: '5px 8px',
  border: 0,
  borderRadius: 6,
  background: 'transparent',
  color: 'var(--lk-fg-2)',
  fontSize: 11,
  textAlign: 'left',
  cursor: 'pointer',
  minWidth: 0,
};

const actionBarStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 4,
  padding: '4px 4px 2px',
  borderTop: '1px solid var(--lk-border)',
  marginTop: 4,
};

const actionButtonStyle: CSSProperties = {
  ...rowButtonStyle,
  width: 'auto',
  flex: '0 0 auto',
  justifyContent: 'center',
  fontSize: 10,
  color: 'var(--lk-fg-2)',
  padding: '4px 8px',
  background: 'var(--lk-bg-3)',
};

const compactFieldStyle: CSSProperties = {
  ...sharedInputStyle,
  height: 26,
  minHeight: 26,
  fontSize: 11,
  padding: '0 8px',
  flex: 1,
  minWidth: 0,
  borderRadius: 6,
};

const formRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  padding: '2px 4px',
  minWidth: 0,
};

function TreeRows({
  nodes,
  depth,
  expanded,
  onToggleFolder,
  onOpenBookmark,
  onDelete,
  onSelectFolder,
  selectedFolderId,
}: {
  nodes: WorkBrowserTreeNode[];
  depth: number;
  expanded: Set<string>;
  onToggleFolder: (folderId: string) => void;
  onOpenBookmark: (url: string) => void;
  onDelete: (nodeId: string) => void;
  onSelectFolder: (folderId: string) => void;
  selectedFolderId: string | null;
}) {
  return (
    <>
      {nodes.map((node) => {
        if (isWorkBrowserFolderNode(node)) {
          const isOpen = expanded.has(node.id);
          return (
            <div key={node.id}>
              <div style={{ display: 'flex', alignItems: 'stretch', gap: 2, minWidth: 0 }}>
                <button
                  type="button"
                  aria-label={isOpen ? uiText('projects.work.browser.collapse.folder.a8c30e') : uiText('projects.work.browser.expand.folder.a8c30f')}
                  style={{ ...rowButtonStyle, width: 24, flex: '0 0 24px', padding: 0, justifyContent: 'center', marginLeft: depth * 12 }}
                  onClick={() => onToggleFolder(node.id)}
                >
                  <Icon name={isOpen ? 'Chev' : 'ChevR'} size="sm" style={{ color: 'var(--lk-fg-4)' }} />
                </button>
                <button
                  type="button"
                  style={{
                    ...rowButtonStyle,
                    flex: 1,
                    background: selectedFolderId === node.id ? 'var(--lk-accent-soft)' : 'transparent',
                    color: selectedFolderId === node.id ? 'var(--lk-accent)' : 'var(--lk-fg-2)',
                  }}
                  onClick={() => onSelectFolder(node.id)}
                >
                  <Icon name="Folder" size="sm" style={{ flexShrink: 0, color: 'var(--lk-fg-4)' }} />
                  <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{node.title}</span>
                </button>
                <button
                  type="button"
                  aria-label={uiText('projects.work.browser.remove.favorite.a8c301')}
                  title={uiText('projects.work.browser.remove.favorite.a8c301')}
                  style={{ ...rowButtonStyle, width: 28, flex: '0 0 28px', padding: 0, justifyContent: 'center' }}
                  onClick={() => onDelete(node.id)}
                >
                  <Icon name="Trash" size="sm" />
                </button>
              </div>
              {isOpen && node.children.length > 0 ? (
                <TreeRows
                  nodes={node.children}
                  depth={depth + 1}
                  expanded={expanded}
                  onToggleFolder={onToggleFolder}
                  onOpenBookmark={onOpenBookmark}
                  onDelete={onDelete}
                  onSelectFolder={onSelectFolder}
                  selectedFolderId={selectedFolderId}
                />
              ) : null}
            </div>
          );
        }
        if (isWorkBrowserBookmarkNode(node)) {
          return (
            <div key={node.id} style={{ display: 'flex', alignItems: 'stretch' }}>
              <button
                type="button"
                style={{
                  ...rowButtonStyle,
                  paddingLeft: 8 + depth * 12 + 18,
                  flex: 1,
                }}
                onClick={() => onOpenBookmark(node.url)}
                title={node.url}
              >
                <Icon name="Web" size="sm" style={{ flexShrink: 0, color: 'var(--lk-fg-4)' }} />
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{node.title}</span>
              </button>
              <button
                type="button"
                aria-label={uiText('projects.work.browser.remove.favorite.a8c301')}
                title={uiText('projects.work.browser.remove.favorite.a8c301')}
                style={{ ...rowButtonStyle, width: 28, flex: '0 0 28px', padding: 0, justifyContent: 'center' }}
                onClick={() => onDelete(node.id)}
              >
                <Icon name="Trash" size="sm" />
              </button>
            </div>
          );
        }
        return null;
      })}
    </>
  );
}

export function WorkBrowserFavoritesDropdown({
  projectId,
  open,
  currentUrl,
  currentTitle,
  selectedFolderId,
  homeUrl,
  onClose,
  onNavigate,
  onSnapshotChange,
  onSelectFolder,
}: {
  projectId: string;
  open: boolean;
  currentUrl: string | null;
  currentTitle: string;
  selectedFolderId: string | null;
  homeUrl: string | null;
  onClose: () => void;
  onNavigate: (url: string) => void;
  onSnapshotChange: (snapshot: WorkBrowserFavoritesSnapshot) => void;
  onSelectFolder: (folderId: string | null) => void;
}) {
  const [snapshot, setSnapshot] = useState(() => readWorkBrowserFavorites(projectId));
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [folderName, setFolderName] = useState('');
  const [bookmarkTitle, setBookmarkTitle] = useState('');

  useEffect(() => {
    if (!open) return;
    const next = readWorkBrowserFavorites(projectId);
    setSnapshot(next);
    onSnapshotChange(next);
    setBookmarkTitle(currentTitle.trim() || currentUrl || '');
  }, [currentTitle, currentUrl, open, onSnapshotChange, projectId]);

  const refresh = useCallback(() => {
    const next = readWorkBrowserFavorites(projectId);
    setSnapshot(next);
    onSnapshotChange(next);
  }, [onSnapshotChange, projectId]);

  const toggleFolder = useCallback((folderId: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  }, []);

  const handleOpenBookmark = useCallback(
    (url: string) => {
      onNavigate(url);
      onClose();
    },
    [onClose, onNavigate],
  );

  const handleDelete = useCallback(
    (nodeId: string) => {
      deleteWorkBrowserNode(projectId, nodeId);
      refresh();
    },
    [projectId, refresh],
  );

  const handleCreateFolder = useCallback(
    (event: FormEvent) => {
      event.preventDefault();
      const name = folderName.trim();
      if (!name) return;
      createWorkBrowserFolder(projectId, name, selectedFolderId);
      if (selectedFolderId) {
        setExpanded((current) => new Set(current).add(selectedFolderId));
      }
      setFolderName('');
      refresh();
    },
    [folderName, projectId, refresh, selectedFolderId],
  );

  const handleAddBookmark = useCallback(
    (event: FormEvent) => {
      event.preventDefault();
      if (!currentUrl) return;
      const title = bookmarkTitle.trim();
      if (!title) return;
      createWorkBrowserBookmark(projectId, title, currentUrl, selectedFolderId);
      if (selectedFolderId) {
        setExpanded((current) => new Set(current).add(selectedFolderId));
      }
      refresh();
    },
    [bookmarkTitle, currentUrl, projectId, refresh, selectedFolderId],
  );

  const handleSetHome = useCallback(() => {
    if (!currentUrl) return;
    writeWorkBrowserHomeUrl(projectId, currentUrl);
    refresh();
  }, [currentUrl, projectId, refresh]);

  const empty = snapshot.roots.length === 0;

  const handleKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    },
    [onClose],
  );

  const folderHint = useMemo(() => {
    if (!selectedFolderId) return uiText('projects.work.browser.favorites.root.a8c304');
    const folder = findFolder(snapshot.roots, selectedFolderId);
    return folder
      ? uiText('projects.work.browser.favorites.in.folder.a8c305', { value0: folder.title })
      : uiText('projects.work.browser.favorites.root.a8c304');
  }, [selectedFolderId, snapshot.roots]);

  if (!open) return null;

  return (
    <div
      className="lk-work-browser-favorites-dropdown"
      role="dialog"
      aria-label={uiText('projects.work.browser.favorites.a8c306')}
      style={dropdownStyle}
      onKeyDown={handleKeyDown}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '4px 8px', minWidth: 0 }}>
        <span style={{ flex: 1, fontSize: 10, color: 'var(--lk-fg-4)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {folderHint}
        </span>
        {selectedFolderId ? (
          <button type="button" style={{ ...actionButtonStyle, padding: '2px 6px', fontSize: 10 }} onClick={() => onSelectFolder(null)}>
            {uiText('projects.work.browser.save.to.root.a8c315')}
          </button>
        ) : null}
      </div>
      {empty ? (
        <div style={{ padding: '8px 10px', fontSize: 11, color: 'var(--lk-fg-3)' }}>{uiText('projects.work.browser.favorites.empty.a8c307')}</div>
      ) : (
        <TreeRows
          nodes={snapshot.roots}
          depth={0}
          expanded={expanded}
          onToggleFolder={toggleFolder}
          onOpenBookmark={handleOpenBookmark}
          onDelete={handleDelete}
          onSelectFolder={onSelectFolder}
          selectedFolderId={selectedFolderId}
        />
      )}
      <div style={actionBarStyle} role="toolbar" aria-label={uiText('projects.work.browser.favorites.actions.a8c308')}>
        <form style={formRowStyle} onSubmit={handleCreateFolder}>
          <input
            className="lk-input lk-control-compact"
            value={folderName}
            onChange={(event) => setFolderName(event.target.value)}
            placeholder={uiText('projects.work.browser.new.folder.prompt.a8c302')}
            aria-label={uiText('projects.work.browser.new.folder.prompt.a8c302')}
            style={compactFieldStyle}
          />
          <button type="submit" style={actionButtonStyle} disabled={!folderName.trim()}>
            <Icon name="Folder" size="sm" /> {uiText('projects.work.browser.new.folder.a8c309')}
          </button>
        </form>
        <form style={formRowStyle} onSubmit={handleAddBookmark}>
          <input
            className="lk-input lk-control-compact"
            value={bookmarkTitle}
            onChange={(event) => setBookmarkTitle(event.target.value)}
            placeholder={uiText('projects.work.browser.add.bookmark.prompt.a8c303')}
            aria-label={uiText('projects.work.browser.add.bookmark.prompt.a8c303')}
            style={compactFieldStyle}
            disabled={!currentUrl}
          />
          <button type="submit" style={actionButtonStyle} disabled={!currentUrl || !bookmarkTitle.trim()}>
            <Icon name="Star" size="sm" /> {uiText('projects.work.browser.add.bookmark.a8c30a')}
          </button>
        </form>
        <div style={formRowStyle}>
          <button type="button" style={{ ...actionButtonStyle, flex: 1 }} disabled={!currentUrl} onClick={handleSetHome}>
            <Icon name="Home" size="sm" /> {uiText('projects.work.browser.set.home.a8c316')}
          </button>
          {homeUrl ? (
            <span style={{ fontSize: 10, color: 'var(--lk-fg-4)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {uiText('projects.work.browser.home.current.a8c317', { value0: homeUrl })}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function findFolder(roots: WorkBrowserTreeNode[], folderId: string): { title: string } | null {
  for (const node of roots) {
    if (isWorkBrowserFolderNode(node)) {
      if (node.id === folderId) return { title: node.title };
      const nested = findFolder(node.children, folderId);
      if (nested) return nested;
    }
  }
  return null;
}
