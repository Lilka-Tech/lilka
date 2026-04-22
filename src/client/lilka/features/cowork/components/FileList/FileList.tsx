import { type CSSProperties, useMemo } from 'react';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { EnrichedFile } from '../../types';

export interface FileListProps {
  files: EnrichedFile[];
  selectedPath: string | null;
  onSelect: (file: EnrichedFile) => void;
  onOpenDirectory?: (file: EnrichedFile) => void;
}

const tableStyle: CSSProperties = {
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: 12.5,
  tableLayout: 'fixed',
};

const headerCellStyle: CSSProperties = {
  padding: '8px 12px',
  textAlign: 'left',
  fontSize: 10.5,
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  color: 'var(--lk-fg-3)',
  fontWeight: 600,
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  position: 'sticky',
  top: 0,
};

const rowStyle: CSSProperties = {
  borderBottom: '1px solid var(--lk-divider)',
  cursor: 'pointer',
  transition: 'background 80ms ease',
};

const cellStyle: CSSProperties = {
  padding: '6px 12px',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};

function formatSize(bytes?: number): string {
  if (bytes == null) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

function formatMtime(mtime?: string): string {
  if (!mtime) return '—';
  try {
    const date = new Date(mtime);
    return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  } catch {
    return mtime;
  }
}

/**
 * FileList — compact Finder-style list view of enriched files. Renders the
 * same data as FileGrid but in tabular form: icon, name, classification,
 * size, modified. Directory rows trigger `onOpenDirectory`; file rows just
 * update `selectedPath`.
 */
export function FileList({ files, selectedPath, onSelect, onOpenDirectory }: FileListProps) {
  const rows = useMemo(() => files, [files]);

  return (
    <div style={{ height: '100%', overflowY: 'auto' }}>
      <table style={tableStyle}>
        <colgroup>
          <col style={{ width: '46%' }} />
          <col style={{ width: '22%' }} />
          <col style={{ width: '16%' }} />
          <col style={{ width: '16%' }} />
        </colgroup>
        <thead>
          <tr>
            <th style={headerCellStyle}>Nome</th>
            <th style={headerCellStyle}>Classificação</th>
            <th style={headerCellStyle}>Tamanho</th>
            <th style={headerCellStyle}>Modificado</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={4} style={{ ...cellStyle, textAlign: 'center', padding: 24, color: 'var(--lk-fg-3)' }}>
                Pasta vazia.
              </td>
            </tr>
          )}
          {rows.map((file) => {
            const selected = selectedPath === file.path;
            return (
              <tr
                key={file.path}
                onClick={() => onSelect(file)}
                onDoubleClick={() => {
                  if (file.isDirectory && onOpenDirectory) onOpenDirectory(file);
                }}
                style={{
                  ...rowStyle,
                  background: selected ? 'var(--lk-accent-soft)' : 'transparent',
                }}
              >
                <td style={{ ...cellStyle, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Icon name={file.isDirectory ? 'Folder' : 'File'} size="sm" style={{ color: file.isDirectory ? 'var(--lk-accent)' : 'var(--lk-fg-3)' }} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{file.name}</span>
                  {file.isNew === true && (
                    <span
                      title="Arquivo novo desde a última visita"
                      style={{
                        fontSize: 10,
                        fontWeight: 600,
                        color: 'var(--lk-accent)',
                        background: 'var(--lk-accent-soft)',
                        padding: '1px 6px',
                        borderRadius: 3,
                      }}
                    >
                      novo
                    </span>
                  )}
                </td>
                <td style={cellStyle}>
                  {file.classification?.suggested ? (
                    <Chip style={{ fontSize: 10 }}>{file.classification.suggested}</Chip>
                  ) : (
                    <span style={{ color: 'var(--lk-fg-4)' }}>—</span>
                  )}
                </td>
                <td style={{ ...cellStyle, color: 'var(--lk-fg-3)', fontFamily: 'var(--lk-ff-mono)' }}>{file.isDirectory ? '—' : formatSize(file.size)}</td>
                <td style={{ ...cellStyle, color: 'var(--lk-fg-3)', fontFamily: 'var(--lk-ff-mono)' }}>{formatMtime(file.mtime)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
