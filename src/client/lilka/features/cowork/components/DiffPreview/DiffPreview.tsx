import { type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, useEffect, useId, useMemo, useRef } from 'react';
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
  background: 'rgba(8, 8, 10, 0.46)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 16,
  overflow: 'auto',
  zIndex: 120,
};

const dialogStyle: CSSProperties = {
  position: 'relative',
  zIndex: 1,
  width: 'min(560px, calc(100vw - 32px))',
  maxHeight: 'calc(100dvh - 32px)',
  background: 'var(--lk-panel)',
  borderRadius: 12,
  border: '1px solid var(--lk-border)',
  boxShadow: 'var(--lk-sh-pop)',
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
  minWidth: 0,
  minHeight: 0,
};

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  minHeight: 52,
  padding: '10px 12px',
  borderBottom: '1px solid var(--lk-border)',
  flexShrink: 0,
  minWidth: 0,
};

const bodyStyle: CSSProperties = {
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  fontSize: 12.5,
  overflow: 'auto',
  minWidth: 0,
  minHeight: 0,
};

const rowStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '72px minmax(0, 1fr)',
  gap: 10,
  alignItems: 'start',
  minWidth: 0,
};

const hashCell: CSSProperties = {
  fontFamily: 'var(--lk-ff-mono)',
  fontSize: 11,
  color: 'var(--lk-fg-2)',
  wordBreak: 'break-all',
  overflowWrap: 'anywhere',
};

const backdropStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  border: 0,
  padding: 0,
  background: 'transparent',
  cursor: 'default',
};

const dialogButtonStyle: CSSProperties = {
  minWidth: 44,
  minHeight: 44,
};

const getFocusableElements = (container: HTMLElement | null) => {
  if (!container) return [];
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((element) => !element.hasAttribute('disabled') && element.getAttribute('aria-hidden') !== 'true');
};

const trapDialogFocus = (event: ReactKeyboardEvent<HTMLElement>, container: HTMLElement | null) => {
  if (event.key !== 'Tab') return;
  const focusableElements = getFocusableElements(container);
  if (focusableElements.length === 0) {
    event.preventDefault();
    return;
  }

  const firstElement = focusableElements[0];
  const lastElement = focusableElements.at(-1);
  if (!lastElement) return;

  if (event.shiftKey && document.activeElement === firstElement) {
    event.preventDefault();
    lastElement.focus();
  } else if (!event.shiftKey && document.activeElement === lastElement) {
    event.preventDefault();
    firstElement.focus();
  }
};

/**
 * DiffPreview — modal overlay comparing two files via
 * `filesystemRouter.diffFiles`. Initial version surfaces the raw hash / size /
 * identical flag returned by the backend; there's no visual-byte diff yet.
 */
export function DiffPreview({ pathA, pathB, onClose }: DiffPreviewProps) {
  const titleId = useId();
  const descriptionId = useId();
  const loadingId = useId();
  const errorId = useId();
  const resultId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const { data, isLoading, error } = trpc.filesystemRouter.diffFiles.useQuery({ pathA, pathB });
  const describedBy = useMemo(() => {
    const ids = [descriptionId];
    if (isLoading) ids.push(loadingId);
    if (error) ids.push(errorId);
    if (data) ids.push(resultId);
    return ids.join(' ');
  }, [data, descriptionId, error, errorId, isLoading, loadingId, resultId]);

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => {
      closeButtonRef.current?.focus({ preventScroll: true });
    });

    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKey);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKey);
      if (previousFocus && document.contains(previousFocus)) previousFocus.focus({ preventScroll: true });
    };
  }, [onClose]);

  return (
    <div style={overlayStyle}>
      <button type="button" tabIndex={-1} onClick={onClose} aria-label="Fechar comparação pelo fundo" style={backdropStyle} />
      <div
        ref={dialogRef}
        style={dialogStyle}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={describedBy}
        onKeyDown={(event) => trapDialogFocus(event, dialogRef.current)}
      >
        <div style={headerStyle}>
          <Icon name="Copy" size="sm" aria-hidden="true" style={{ color: 'var(--lk-fg-3)', flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div id={titleId} style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--lk-fg)' }}>
              Comparar arquivos
            </div>
            <div id={descriptionId} style={{ marginTop: 2, fontSize: 11.5, lineHeight: 1.35, color: 'var(--lk-fg-3)', overflowWrap: 'anywhere' }}>
              Verificação por SHA-256 entre dois arquivos selecionados.
            </div>
          </div>
          <Button ref={closeButtonRef} variant="ghost" size="sm" iconOnly onClick={onClose} aria-label="Fechar comparação" style={dialogButtonStyle}>
            <Icon name="X" size="sm" aria-hidden="true" />
          </Button>
        </div>

        <div style={bodyStyle}>
          {isLoading && (
            <div id={loadingId} role="status" aria-live="polite" style={{ color: 'var(--lk-fg-3)', lineHeight: 1.45 }}>
              Calculando hashes dos arquivos.
            </div>
          )}
          {error && (
            <div id={errorId} role="alert" style={{ color: 'var(--lk-err, var(--lk-fg-3))', lineHeight: 1.45, overflowWrap: 'anywhere' }}>
              Não foi possível comparar os arquivos. {error.message}
            </div>
          )}
          {data && (
            <>
              <div id={resultId}>
                {data.identical ? (
                  <Chip tone="ok" leftIcon={<Icon name="Check" size="sm" />}>
                    Idênticos (SHA-256 match)
                  </Chip>
                ) : (
                  <Chip tone="info">Diferem</Chip>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <DiffRow label="A" path={pathA} hash={data.hashA as string} size={data.sizeA as number} />
                <DiffRow label="B" path={pathB} hash={data.hashB as string} size={data.sizeB as number} />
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
        minWidth: 0,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, minWidth: 0 }}>
        <Chip tone="default" style={{ fontFamily: 'var(--lk-ff-mono)', flexShrink: 0 }}>
          {label}
        </Chip>
        <div style={{ flex: '1 1 auto', minWidth: 0, fontSize: 12, color: 'var(--lk-fg)', overflowWrap: 'anywhere', lineHeight: 1.35 }} title={path}>
          {path}
        </div>
        <span style={{ flexShrink: 0, fontSize: 11, color: 'var(--lk-fg-3)', fontFamily: 'var(--lk-ff-mono)', lineHeight: 1.35 }}>{formatSize(size)}</span>
      </div>
      <div style={rowStyle}>
        <span style={{ color: 'var(--lk-fg-3)' }}>SHA-256</span>
        <span style={hashCell}>{hash}</span>
      </div>
    </div>
  );
}
