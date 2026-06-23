import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { getElectronAPI } from '@/client/lilka/lib/electron';
import { trpc } from '@/client/lilka/service';
import type { EnrichedFile } from '../../types';

export interface FilePreviewProps {
  file: EnrichedFile;
  onClose: () => void;
}

interface FilePreviewData {
  mimeType: string;
  base64: string;
}

const overlayStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 90,
  display: 'grid',
  placeItems: 'center',
  padding: 16,
};

const backdropStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  border: 0,
  padding: 0,
  background: 'rgba(8, 8, 10, 0.46)',
  cursor: 'default',
};

const modalStyle: CSSProperties = {
  position: 'relative',
  zIndex: 1,
  width: 'min(980px, calc(100vw - 32px))',
  height: 'min(720px, calc(100vh - 32px))',
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  minHeight: 0,
  borderRadius: 10,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-panel)',
  boxShadow: 'var(--lk-sh-pop)',
  overflow: 'hidden',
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
  flexWrap: 'wrap',
};

const contentStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  padding: 16,
  background: 'var(--lk-bg)',
  overflow: 'auto',
};

const emptyStateStyle: CSSProperties = {
  height: '100%',
  display: 'flex',
  minWidth: 0,
};

const textExtensions = new Set([
  'css',
  'csv',
  'env',
  'html',
  'js',
  'json',
  'jsx',
  'log',
  'md',
  'mdx',
  'py',
  'rs',
  'sh',
  'sql',
  'toml',
  'ts',
  'tsx',
  'txt',
  'xml',
  'yaml',
  'yml',
]);

function extensionOf(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
}

function isTextPreview(name: string, mimeType: string): boolean {
  if (mimeType.startsWith('text/')) return true;
  if (['application/json', 'application/javascript', 'application/xml'].includes(mimeType)) return true;
  return textExtensions.has(extensionOf(name));
}

function decodeBase64Text(base64: string): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

function formatBytes(bytes?: number): string {
  if (bytes == null) return 'Tamanho desconhecido';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

export function FilePreview({ file, onClose }: FilePreviewProps) {
  const [openError, setOpenError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previewQuery = trpc.filesystemRouter.readFileBinary.useQuery({ path: file.path }, { enabled: !file.isDirectory, retry: false });
  const previewData = previewQuery.data as unknown as FilePreviewData | undefined;
  const dataUrl = previewData ? `data:${previewData.mimeType};base64,${previewData.base64}` : null;
  const textPreview = useMemo(() => {
    if (!previewData || !isTextPreview(file.name, previewData.mimeType)) return null;
    try {
      return decodeBase64Text(previewData.base64);
    } catch {
      return null;
    }
  }, [file.name, previewData]);

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = getFocusableElements(panelRef.current);
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (previousFocus && document.contains(previousFocus)) previousFocus.focus();
    };
  }, [onClose]);

  const handleOpenInApp = async () => {
    setOpenError(null);
    const api = getElectronAPI();
    if (!api?.openPath) {
      setOpenError('Abrir no app está disponível no aplicativo desktop.');
      return;
    }
    try {
      await api.openPath(file.path);
    } catch (error) {
      setOpenError(error instanceof Error ? error.message : 'Não foi possível abrir no app.');
    }
  };

  return (
    <div style={overlayStyle} role="dialog" aria-modal="true" aria-labelledby="cowork-file-preview-title">
      <button type="button" aria-label="Fechar pré-visualização" onClick={onClose} style={backdropStyle} />
      <div ref={panelRef} style={modalStyle} tabIndex={-1}>
        <div style={headerStyle}>
          <Icon name="File" size="md" style={{ color: 'var(--lk-accent)' }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              id="cowork-file-preview-title"
              style={{ fontSize: 13, fontWeight: 650, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              title={file.name}
            >
              {file.name}
            </div>
            <div
              style={{ fontSize: 11, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              title={`${formatBytes(file.size)} · ${previewData?.mimeType ?? file.mimeHint ?? 'tipo desconhecido'}`}
            >
              {formatBytes(file.size)} · {previewData?.mimeType ?? file.mimeHint ?? 'tipo desconhecido'}
            </div>
          </div>
          <Button variant="default" size="sm" onClick={() => void handleOpenInApp()} leftIcon={<Icon name="Arrow" size="sm" />}>
            Abrir no app
          </Button>
          <Button ref={closeButtonRef} variant="ghost" size="sm" iconOnly onClick={onClose} aria-label="Fechar pré-visualização">
            <Icon name="X" size="sm" />
          </Button>
        </div>

        <div style={contentStyle}>
          {previewQuery.isLoading && (
            <div style={emptyStateStyle}>
              <EmptyState
                icon="Refresh"
                title="Carregando pré-visualização"
                description="Lendo o arquivo local para escolher o melhor renderizador disponível."
                density="fill"
                role="status"
              />
            </div>
          )}
          {previewQuery.isError && (
            <div style={emptyStateStyle}>
              <EmptyState
                icon="File"
                title="Não foi possível carregar a pré-visualização"
                description={previewQuery.error?.message ?? 'Abra o arquivo no app para continuar.'}
                tone="error"
                density="fill"
                role="alert"
              />
            </div>
          )}
          {openError && (
            <InlineStatus tone="error" compact style={{ marginBottom: 10 }}>
              Não foi possível abrir no app: {openError}
            </InlineStatus>
          )}
          {!previewQuery.isLoading && !previewQuery.isError && dataUrl && previewData?.mimeType.startsWith('image/') && (
            <img src={dataUrl} alt={file.name} style={{ display: 'block', maxWidth: '100%', maxHeight: '100%', margin: '0 auto', objectFit: 'contain' }} />
          )}
          {!previewQuery.isLoading && !previewQuery.isError && dataUrl && previewData?.mimeType === 'application/pdf' && (
            <iframe src={dataUrl} title={file.name} style={{ width: '100%', height: '100%', minHeight: 560, border: 0, background: 'white' }} />
          )}
          {!previewQuery.isLoading && !previewQuery.isError && dataUrl && previewData?.mimeType.startsWith('audio/') && (
            <div style={{ ...emptyStateStyle, alignItems: 'center', justifyContent: 'center' }}>
              {/* biome-ignore lint/a11y/useMediaCaption: local previews do not have caption sidecars. */}
              <audio src={dataUrl} controls style={{ width: 'min(520px, 100%)' }} />
            </div>
          )}
          {!previewQuery.isLoading && !previewQuery.isError && dataUrl && previewData?.mimeType.startsWith('video/') && (
            <>
              {/* biome-ignore lint/a11y/useMediaCaption: local previews do not have caption sidecars. */}
              <video src={dataUrl} controls style={{ display: 'block', width: '100%', maxHeight: '100%', background: 'black' }} />
            </>
          )}
          {!previewQuery.isLoading && !previewQuery.isError && textPreview !== null && (
            <pre
              style={{
                margin: 0,
                fontFamily: 'var(--lk-ff-mono)',
                fontSize: 12,
                lineHeight: 1.55,
                color: 'var(--lk-fg)',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            >
              {textPreview}
            </pre>
          )}
          {!previewQuery.isLoading &&
            !previewQuery.isError &&
            dataUrl &&
            !previewData?.mimeType.startsWith('image/') &&
            previewData?.mimeType !== 'application/pdf' &&
            !previewData?.mimeType.startsWith('audio/') &&
            !previewData?.mimeType.startsWith('video/') &&
            textPreview === null && (
              <div style={emptyStateStyle}>
                <EmptyState
                  icon="File"
                  title={file.name}
                  description={`${previewData?.mimeType ?? 'Arquivo binário'} não tem pré-visualização embutida. Use Abrir no app para inspecionar o arquivo.`}
                  density="fill"
                  role="note"
                />
              </div>
            )}
        </div>
      </div>
    </div>
  );
}

function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  const selector = [
    'a[href]',
    'button:not([disabled])',
    'textarea:not([disabled])',
    'input:not([disabled])',
    'select:not([disabled])',
    'audio[controls]',
    'video[controls]',
    'iframe',
    '[tabindex]:not([tabindex="-1"])',
  ].join(',');
  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter((element) => !element.hasAttribute('disabled'));
}
