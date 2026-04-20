import type { CSSProperties } from 'react';
import type { EnrichedFile } from '../../types';
import { FileTile } from './FileTile';

export interface FileGridBucket {
  label: string;
  files: EnrichedFile[];
}

export interface FileGridProps {
  buckets: FileGridBucket[];
  selectedPath: string | null;
  onSelect: (path: string) => void;
  /** Optional; when set, fires on double-click (e.g. to open folders). */
  onOpen?: (path: string) => void;
}

const sectionHeaderStyle: CSSProperties = {
  fontSize: 10.5,
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  color: 'var(--lk-fg-4)',
  fontWeight: 600,
  marginBottom: 10,
};

const gridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))',
  gap: 6,
};

/**
 * FileGrid — renders date-bucketed sections of `FileTile`s. Bucketing is done
 * by the page (see `groupByDate` in `CoworkPage`) so the grid stays a dumb
 * presenter and the empty/loading states are owned by the caller.
 * Mirrors mock `FileGrid` (cowork-mode.jsx:224-230) with additional section
 * headers (Hoje / Ontem / Semana passada).
 */
export function FileGrid({ buckets, selectedPath, onSelect, onOpen }: FileGridProps) {
  if (buckets.length === 0) {
    return <div style={{ padding: 32, textAlign: 'center', color: 'var(--lk-fg-3)', fontSize: 12 }}>Pasta vazia.</div>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {buckets.map((bucket) => (
        <section key={bucket.label}>
          <div style={sectionHeaderStyle}>{bucket.label}</div>
          <div style={gridStyle}>
            {bucket.files.map((file) => (
              <FileTile
                key={file.path}
                file={file}
                selected={selectedPath === file.path}
                onClick={() => onSelect(file.path)}
                onDoubleClick={onOpen ? () => onOpen(file.path) : undefined}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
