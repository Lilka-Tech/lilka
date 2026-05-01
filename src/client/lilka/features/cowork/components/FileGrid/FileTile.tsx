import type { CSSProperties, MouseEvent } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { FileSystemIconGlyph } from '@/client/lilka/components/molecules/FileSystemIcon';
import type { ResolvedIcon } from '@/server/shared/schemas/appearance-schemas';
import type { EnrichedFile } from '../../types';
import { formatRelativeDate, formatSize } from './fileVisual';

export interface FileTileProps {
  file: EnrichedFile;
  iconName: IconName;
  resolvedIcon?: ResolvedIcon;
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
  maxWidth: 110,
};

/**
 * FileTile — 130px grid cell with themed icon thumbnail, filename, size/date
 * caption and a subtle favorite marker for starred folders.
 * Mirrors mock `FileTile` (cowork-mode.jsx:195-222).
 */
export function FileTile({ file, iconName, resolvedIcon, selected = false, favorite = false, onClick, onDoubleClick, onContextMenu }: FileTileProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
      style={{
        ...tileBase,
        background: selected ? 'var(--lk-accent-soft)' : 'transparent',
        borderColor: selected ? 'var(--lk-accent)' : 'transparent',
      }}
      aria-pressed={selected}
      title={file.name}
    >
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
      <div style={{ width: '100%', textAlign: 'center' }}>
        <div style={{ fontSize: 11.5, fontWeight: 500, ...ellipsed, color: 'var(--lk-fg)' }} title={file.name}>
          {file.name}
        </div>
        <div style={{ fontSize: 10, color: 'var(--lk-fg-3)', marginTop: 2 }}>
          {formatSize(file.size)} · {formatRelativeDate(file.mtime)}
        </div>
      </div>
    </button>
  );
}
