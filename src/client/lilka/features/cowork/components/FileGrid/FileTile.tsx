import type { CSSProperties, DragEvent, MouseEvent } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { FileSystemIconGlyph } from '@/client/lilka/components/molecules/FileSystemIcon';
import type { GitTreeStatus } from '@/client/lilka/features/workspace-files';
import { LILKA_FILE_CONTEXT_MIME } from '@/client/lilka/hooks/useAttachments';
import type { ResolvedIcon } from '@/server/shared/schemas/appearance-schemas';
import type { EnrichedFile } from '../../types';
import { formatRelativeDate, formatSize } from './fileVisual';

export interface FileTileProps {
  file: EnrichedFile;
  iconName: IconName;
  resolvedIcon?: ResolvedIcon;
  gitStatus?: GitTreeStatus | null;
  selected?: boolean;
  favorite?: boolean;
  onClick?: () => void;
  onDoubleClick?: () => void;
  onContextMenu?: (event: MouseEvent<HTMLButtonElement>) => void;
}

const tileBase: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  padding: 10,
  borderRadius: 8,
  cursor: 'pointer',
  textAlign: 'left',
  alignItems: 'center',
  border: '1px solid transparent',
  background: 'transparent',
  position: 'relative',
  minWidth: 0,
  minHeight: 128,
  overflow: 'hidden',
  touchAction: 'manipulation',
};

const favoriteBadge: CSSProperties = {
  position: 'absolute',
  top: -4,
  right: -4,
  width: 14,
  height: 14,
  borderRadius: 999,
  background: 'var(--lk-panel)',
  color: 'var(--lk-fg-4)',
  display: 'grid',
  placeItems: 'center',
  fontSize: 9,
  border: '2px solid var(--lk-bg)',
};

const ellipsed: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  maxWidth: '100%',
};

const gitStatusBadgeStyle: CSSProperties = {
  position: 'absolute',
  top: 6,
  right: 6,
  minWidth: 16,
  height: 16,
  borderRadius: 5,
  display: 'grid',
  placeItems: 'center',
  background: 'var(--lk-panel)',
  border: '1px solid currentColor',
  fontSize: 10,
  fontWeight: 700,
  lineHeight: 1,
};

function startFileDrag(event: DragEvent<HTMLButtonElement>, file: EnrichedFile): void {
  if (file.isDirectory) return;
  event.dataTransfer.effectAllowed = 'copy';
  event.dataTransfer.setData(LILKA_FILE_CONTEXT_MIME, JSON.stringify({ path: file.path, name: file.name }));
  event.dataTransfer.setData('text/plain', file.path);
}

function describeFileTile(file: EnrichedFile, gitStatus?: GitTreeStatus | null, favorite?: boolean): string {
  const kind = file.isDirectory ? 'Pasta' : 'Arquivo';
  const state = gitStatus ? `, status Git: ${gitStatus.title}` : '';
  const favoriteState = favorite ? ', favorita' : '';
  return `${kind} ${file.name}${favoriteState}${state}`;
}

/**
 * FileTile — 130px grid cell with themed icon thumbnail, filename, size/date
 * caption and a subtle favorite marker for starred folders.
 * Mirrors mock `FileTile` (cowork-mode.jsx:195-222).
 */
export function FileTile({
  file,
  iconName,
  resolvedIcon,
  gitStatus = null,
  selected = false,
  favorite = false,
  onClick,
  onDoubleClick,
  onContextMenu,
}: FileTileProps) {
  const deleted = gitStatus?.kind === 'deleted';
  return (
    <button
      type="button"
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
      draggable={!file.isDirectory && !deleted}
      onDragStart={(event) => startFileDrag(event, file)}
      style={{
        ...tileBase,
        background: selected
          ? 'var(--lk-accent-soft)'
          : gitStatus && gitStatus.kind !== 'ignored'
            ? `color-mix(in srgb, ${gitStatus.color} 8%, transparent)`
            : 'transparent',
        borderColor: selected ? 'var(--lk-accent)' : gitStatus ? gitStatus.color : 'transparent',
        color: deleted || gitStatus?.kind === 'ignored' ? 'var(--lk-fg-4)' : undefined,
      }}
      aria-pressed={selected}
      aria-label={describeFileTile(file, gitStatus, favorite)}
      title={gitStatus ? `${file.name} (${gitStatus.title})` : file.name}
    >
      {gitStatus && (
        <span style={{ ...gitStatusBadgeStyle, color: gitStatus.color }} title={gitStatus.title}>
          {gitStatus.label}
        </span>
      )}
      <FileSystemIconGlyph icon={iconName} resolvedIcon={resolvedIcon} isDirectory={file.isDirectory} variant="tile" selected={selected}>
        {favorite && (
          <div
            style={{ ...favoriteBadge, color: selected ? 'var(--lk-accent)' : 'var(--lk-fg-4)' }}
            role="img"
            aria-label="Pasta favorita"
            title="Pasta favorita"
          >
            <Icon name="StarF" size="sm" fill="currentColor" style={{ width: 8, height: 8 }} />
          </div>
        )}
      </FileSystemIconGlyph>
      <div style={{ width: '100%', minWidth: 0, textAlign: 'center', display: 'grid', gap: 2 }}>
        <div
          style={{
            fontSize: 12,
            fontWeight: 500,
            ...ellipsed,
            color: deleted ? 'var(--lk-fg-4)' : 'var(--lk-fg)',
            textDecoration: deleted ? 'line-through' : 'none',
            overflowWrap: 'anywhere',
          }}
          title={file.name}
        >
          {file.name}
        </div>
        <div
          style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
          title={`${formatSize(file.size)} · ${formatRelativeDate(file.mtime)}`}
        >
          {formatSize(file.size)} · {formatRelativeDate(file.mtime)}
        </div>
      </div>
    </button>
  );
}
