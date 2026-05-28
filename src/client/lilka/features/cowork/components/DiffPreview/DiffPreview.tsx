import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { trpc } from '@/client/lilka/service';
import { formatSize } from '../FileGrid/fileVisual';

export interface DiffPreviewProps {
  pathA: string;
  pathB: string;
  onClose: () => void;
}

const overlayStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(0, 0, 0, 0.48)',
  display: 'grid',
  placeItems: 'center',
  zIndex: 120,
};

const dialogStyle: CSSProperties = {
  width: 520,
  maxWidth: 'calc(100vw - 32px)',
  background: 'var(--lk-panel)',
  borderRadius: 12,
  border: '1px solid var(--lk-border)',
  boxShadow: 'var(--lk-sh-3, 0 8px 24px rgba(0,0,0,.18))',
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
};

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '12px 16px',
  borderBottom: '1px solid var(--lk-border)',
};

const bodyStyle: CSSProperties = {
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  fontSize: 12.5,
};

const rowStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '90px 1fr',
  gap: 10,
  alignItems: 'center',
};

const hashCell: CSSProperties = {
  fontFamily: 'var(--lk-ff-mono)',
  fontSize: 11,
  color: 'var(--lk-fg-2)',
  wordBreak: 'break-all',
};

/**
 * DiffPreview — modal overlay comparing two files via
 * `filesystemRouter.diffFiles`. Initial version surfaces the raw hash / size /
 * identical flag returned by the backend; there's no visual-byte diff yet.
 */
export function DiffPreview({ pathA, pathB, onClose }: DiffPreviewProps) {
  const { data, isLoading, error } = trpc.filesystemRouter.diffFiles.useQuery({ pathA, pathB });

  return (
    <div style={overlayStyle} role="dialog" aria-modal="true" aria-label="Comparar arquivos">
      <button
        type="button"
        onClick={onClose}
        aria-label="Fechar"
        style={{ position: 'absolute', inset: 0, background: 'transparent', border: 0, padding: 0, cursor: 'default' }}
      />
      <div style={dialogStyle}>
        <div style={headerStyle}>
          <Icon name="Copy" size="sm" style={{ color: 'var(--lk-fg-3)' }} />
          <div style={{ flex: 1, fontSize: 13.5, fontWeight: 600 }}>Comparar arquivos</div>
          <Button variant="ghost" size="sm" iconOnly onClick={onClose} aria-label="Fechar">
            <Icon name="X" size="sm" />
          </Button>
        </div>

        <div style={bodyStyle}>
          {isLoading && <div style={{ color: 'var(--lk-fg-3)' }}>Calculando hashes…</div>}
          {error && (
            <div role="alert" style={{ color: 'var(--lk-fg-3)' }}>
              Falhou ao comparar: {error.message}
            </div>
          )}
          {data && (
            <>
              <div>
                {data.identical ? (
                  <Chip tone="ok" leftIcon={<Icon name="Check" size="sm" />}>
                    Idênticos (SHA-256 match)
                  </Chip>
                ) : (
                  <Chip tone="info">Diferem</Chip>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <DiffRow label="A" path={pathA} hash={data.hashA} size={data.sizeA} />
                <DiffRow label="B" path={pathB} hash={data.hashB} size={data.sizeB} />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function DiffRow({ label, path, hash, size }: { label: string; path: string; hash: string; size: number }) {
  return (
    <div
      style={{
        border: '1px solid var(--lk-border)',
        borderRadius: 8,
        padding: 10,
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        background: 'var(--lk-bg-2)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Chip tone="default" style={{ fontFamily: 'var(--lk-ff-mono)' }}>
          {label}
        </Chip>
        <div style={{ fontSize: 12, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={path}>
          {path}
        </div>
        <div style={{ flex: 1 }} />
        <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', fontFamily: 'var(--lk-ff-mono)' }}>{formatSize(size)}</span>
      </div>
      <div style={rowStyle}>
        <span style={{ color: 'var(--lk-fg-3)' }}>SHA-256</span>
        <span style={hashCell}>{hash}</span>
      </div>
    </div>
  );
}
