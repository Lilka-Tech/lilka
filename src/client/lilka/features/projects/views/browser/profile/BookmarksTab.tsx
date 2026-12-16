import { type CSSProperties, type FormEvent, useCallback, useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { resolveWorkBrowserTabFavicon } from '../workBrowserFavicon';
import {
  createWorkBrowserBookmark,
  createWorkBrowserFolder,
  deleteWorkBrowserNode,
  isWorkBrowserFolderNode,
  readWorkBrowserFavorites,
  subscribeWorkBrowserFavorites,
  type WorkBrowserFavoritesSnapshot,
  type WorkBrowserTreeNode,
} from '../workBrowserFavoritesStorage';

const cardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  padding: 12,
  background: 'var(--lk-panel, var(--lk-bg-2))',
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
};

const rowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '6px 8px',
  borderRadius: 6,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  minWidth: 0,
};

const rowMainButtonStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  border: 0,
  padding: 0,
  background: 'transparent',
  color: 'var(--lk-fg)',
  textAlign: 'left',
  cursor: 'pointer',
};

const iconActionButtonStyle: CSSProperties = {
  display: 'inline-grid',
  placeItems: 'center',
  width: 24,
  height: 24,
  border: 0,
  borderRadius: 5,
  background: 'transparent',
  color: 'var(--lk-fg-3)',
  cursor: 'pointer',
  flexShrink: 0,
};

function BookmarkGlyph({ url }: { url: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = resolveWorkBrowserTabFavicon(url);
  if (!src || failedSrc === src) {
    return (
      <Icon
        name="Web"
        size="sm"
        style={{
          width: 13,
          height: 13,
          flexShrink: 0,
          color: 'var(--lk-fg-3)',
        }}
      />
    );
  }
  return (
    <img
      src={src}
      alt=""
      width={13}
      height={13}
      style={{
        width: 13,
        height: 13,
        flexShrink: 0,
        objectFit: 'contain',
        borderRadius: 2,
      }}
      onError={() => setFailedSrc(src)}
    />
  );
}

function BookmarkTreeRows({
  nodes,
  depth = 0,
  onOpenUrl,
  onDeleteNode,
}: {
  nodes: WorkBrowserTreeNode[];
  depth?: number;
  onOpenUrl?: (url: string) => void;
  onDeleteNode: (nodeId: string) => void;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  return (
    <Stack gap={6} style={{ paddingLeft: depth > 0 ? 14 : 0 }}>
      {nodes.map((node) => {
        if (isWorkBrowserFolderNode(node)) {
          const isOpen = expanded.has(node.id);
          return (
            <Stack key={node.id} gap={6}>
              <div style={rowStyle} data-bookmark-folder={node.id}>
                <button
                  type="button"
                  style={rowMainButtonStyle}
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
                  <Icon name={isOpen ? 'Chev' : 'ChevR'} size="sm" style={{ flexShrink: 0, color: 'var(--lk-fg-3)' }} />
                  <Icon name="Folder" size="sm" style={{ flexShrink: 0, color: 'var(--lk-accent)' }} />
                  <Text
                    size={12}
                    weight={500}
                    style={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {node.title}
                  </Text>
                </button>
                <button
                  type="button"
                  style={iconActionButtonStyle}
                  aria-label={uiText('browser.bookmarks.deleteFolder')}
                  title={uiText('browser.bookmarks.deleteFolder')}
                  onClick={() => onDeleteNode(node.id)}
                >
                  <Icon name="Trash" size="sm" />
                </button>
              </div>
              {isOpen && node.children.length > 0 ? (
                <BookmarkTreeRows nodes={node.children} depth={depth + 1} onOpenUrl={onOpenUrl} onDeleteNode={onDeleteNode} />
              ) : null}
            </Stack>
          );
        }

        return (
          <div key={node.id} style={rowStyle} data-bookmark-node={node.id}>
            <button
              type="button"
              style={{
                ...rowMainButtonStyle,
                cursor: onOpenUrl ? 'pointer' : 'default',
              }}
              title={node.url}
              onClick={() => onOpenUrl?.(node.url)}
            >
              <BookmarkGlyph url={node.url} />
              <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
                <Text
                  size={12}
                  weight={500}
                  style={{
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {node.title}
                </Text>
                <Text
                  size={10}
                  tone="muted"
                  style={{
                    fontFamily: 'var(--lk-ff-mono)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {node.url}
                </Text>
              </Stack>
            </button>
            <button
              type="button"
              style={iconActionButtonStyle}
              aria-label={uiText('browser.bookmarks.delete')}
              title={uiText('browser.bookmarks.delete')}
              onClick={() => onDeleteNode(node.id)}
            >
              <Icon name="Trash" size="sm" />
            </button>
          </div>
        );
      })}
    </Stack>
  );
}

export function BookmarksTab({ projectId, onOpenUrl, onMutated }: { projectId: string; onOpenUrl?: (url: string) => void; onMutated?: () => void }) {
  const [snapshot, setSnapshot] = useState<WorkBrowserFavoritesSnapshot>(() => readWorkBrowserFavorites(projectId));
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [folderTitle, setFolderTitle] = useState('');
  const [invalidUrl, setInvalidUrl] = useState(false);

  useEffect(() => {
    setSnapshot(readWorkBrowserFavorites(projectId));
    return subscribeWorkBrowserFavorites(projectId, setSnapshot);
  }, [projectId]);

  const handleAddBookmark = useCallback(
    (event: FormEvent) => {
      event.preventDefault();
      const trimmedUrl = url.trim();
      const created = createWorkBrowserBookmark(projectId, title.trim() || trimmedUrl, trimmedUrl);
      if (!created) {
        setInvalidUrl(true);
        return;
      }
      setInvalidUrl(false);
      setTitle('');
      setUrl('');
      setSnapshot(readWorkBrowserFavorites(projectId));
      onMutated?.();
    },
    [onMutated, projectId, title, url],
  );

  const handleAddFolder = useCallback(
    (event: FormEvent) => {
      event.preventDefault();
      const created = createWorkBrowserFolder(projectId, folderTitle);
      if (!created) return;
      setFolderTitle('');
      setSnapshot(readWorkBrowserFavorites(projectId));
      onMutated?.();
    },
    [folderTitle, onMutated, projectId],
  );

  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      if (!deleteWorkBrowserNode(projectId, nodeId)) return;
      setSnapshot(readWorkBrowserFavorites(projectId));
      onMutated?.();
    },
    [onMutated, projectId],
  );

  return (
    <Stack gap={12}>
      <div style={cardStyle}>
        <Stack gap={2}>
          <Text size={12} weight={600}>
            {uiText('browser.bookmarks.title')}
          </Text>
          <Text size={11} tone="muted">
            {uiText('browser.bookmarks.subtitle')}
          </Text>
        </Stack>

        <form onSubmit={handleAddBookmark}>
          <Inline gap={6} wrap align="center">
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={uiText('browser.bookmarks.titlePlaceholder')}
              aria-label={uiText('browser.bookmarks.titlePlaceholder')}
              style={{
                ...inputStyle,
                flex: '1 1 130px',
                minWidth: 110,
                height: 30,
                minHeight: 30,
                fontSize: 12,
              }}
            />
            <input
              value={url}
              onChange={(event) => {
                if (invalidUrl) setInvalidUrl(false);
                setUrl(event.target.value);
              }}
              placeholder={uiText('browser.bookmarks.urlPlaceholder')}
              aria-label={uiText('browser.bookmarks.urlPlaceholder')}
              aria-invalid={invalidUrl || undefined}
              style={{
                ...inputStyle,
                flex: '2 1 180px',
                minWidth: 140,
                height: 30,
                minHeight: 30,
                fontSize: 12,
                fontFamily: 'var(--lk-ff-mono)',
                borderColor: invalidUrl ? 'var(--lk-danger)' : undefined,
              }}
            />
            <Button type="submit" variant="primary" size="sm" disabled={!url.trim()}>
              <Icon name="Plus" size="sm" />
              {uiText('browser.bookmarks.addButton')}
            </Button>
          </Inline>
        </form>

        <form onSubmit={handleAddFolder}>
          <Inline gap={6} align="center">
            <input
              value={folderTitle}
              onChange={(event) => setFolderTitle(event.target.value)}
              placeholder={uiText('browser.bookmarks.folderPlaceholder')}
              aria-label={uiText('browser.bookmarks.folderPlaceholder')}
              style={{
                ...inputStyle,
                flex: 1,
                minWidth: 120,
                height: 30,
                minHeight: 30,
                fontSize: 12,
              }}
            />
            <Button type="submit" variant="default" size="sm" disabled={!folderTitle.trim()}>
              <Icon name="FolderPlus" size="sm" />
              {uiText('browser.bookmarks.addFolderButton')}
            </Button>
          </Inline>
        </form>
      </div>

      <div style={cardStyle}>
        {snapshot.roots.length === 0 ? (
          <Text as="p" size={12} tone="muted" role="status">
            {uiText('browser.bookmarks.empty')}
          </Text>
        ) : (
          <BookmarkTreeRows nodes={snapshot.roots} onOpenUrl={onOpenUrl} onDeleteNode={handleDeleteNode} />
        )}
      </div>
    </Stack>
  );
}
