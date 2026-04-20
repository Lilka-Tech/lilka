import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { EnrichedFile } from '../../types';
import { formatRelativeDate, formatSize, resolveFileVisual } from './fileVisual';

export interface FileTileProps {
  file: EnrichedFile;
  selected?: boolean;
  onClick?: () => void;
  onDoubleClick?: () => void;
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

const thumbBase: CSSProperties = {
  width: 64,
  height: 80,
  borderRadius: 8,
  color: '#fff',
  display: 'grid',
  placeItems: 'center',
  fontSize: 11,
  fontFamily: 'var(--lk-ff-mono)',
  fontWeight: 600,
  boxShadow: 'var(--lk-sh-2, 0 1px 2px rgba(0,0,0,.12))',
  position: 'relative',
};

const sparkleBadge: CSSProperties = {
  position: 'absolute',
  top: -4,
  right: -4,
  width: 14,
  height: 14,
  borderRadius: 999,
  background: 'var(--lk-accent)',
  color: '#fff',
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
 * FileTile — 130px grid cell with coloured thumbnail, filename, size/date
 * caption and (when present) the Scout classification hint. Renders a
 * sparkles badge in the thumbnail corner whenever `classification` is not
 * null, matching the mock's "classified by IA" affordance.
 * Mirrors mock `FileTile` (cowork-mode.jsx:195-222).
 */
export function FileTile({ file, selected = false, onClick, onDoubleClick }: FileTileProps) {
  const vis = resolveFileVisual(file);
  const hasClassification = file.classification != null;
  const classificationTitle = file.classification
    ? `Scout sugere: ${file.classification.suggested}${
        typeof file.classification.confidence === 'number' ? ` (${Math.round(file.classification.confidence * 100)}%)` : ''
      }`
    : 'Classificado pelo Scout';

  return (
    <button
      type="button"
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      style={{
        ...tileBase,
        background: selected ? 'var(--lk-accent-soft)' : 'transparent',
        borderColor: selected ? 'var(--lk-accent)' : 'transparent',
      }}
      aria-pressed={selected}
      title={file.name}
    >
      <div style={{ ...thumbBase, background: vis.bg }}>
        {vis.ext}
        {hasClassification && (
          <div style={sparkleBadge} role="img" aria-label={classificationTitle} title={classificationTitle}>
            <Icon name="Sparkles" size="sm" style={{ width: 7, height: 7 }} />
          </div>
        )}
      </div>
      <div style={{ width: '100%', textAlign: 'center' }}>
        <div style={{ fontSize: 11.5, fontWeight: 500, ...ellipsed, color: 'var(--lk-fg)' }} title={file.name}>
          {file.name}
        </div>
        <div style={{ fontSize: 10, color: 'var(--lk-fg-3)', marginTop: 2 }}>
          {formatSize(file.size)} · {formatRelativeDate(file.mtime)}
        </div>
        {file.classification?.suggested && (
          <div
            style={{
              fontSize: 10,
              color: 'var(--lk-accent)',
              marginTop: 3,
              fontWeight: 500,
              ...ellipsed,
            }}
            title={file.classification.suggested}
          >
            → {file.classification.suggested}
          </div>
        )}
      </div>
    </button>
  );
}
