import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { getElectronAPI } from '@/client/lilka/lib/electron';
import { trpc } from '@/client/lilka/service';
import type { EnrichedFile } from '../../types';

export interface FilePreviewProps {
  file: EnrichedFile;
  onClose: () => void;
}

const overlayStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 90,
  display: 'grid',
  placeItems: 'center',
  padding: 24,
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
  width: 'min(980px, calc(100vw - 48px))',
  height: 'min(720px, calc(100vh - 48px))',
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  minHeight: 0,
  borderRadius: 10,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-panel)',
  boxShadow: 'var(--lk-sh-3, 0 20px 70px rgba(0,0,0,.32))',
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
  display: 'grid',
  placeItems: 'center',
  color: 'var(--lk-fg-3)',
  fontSize: 12.5,
  textAlign: 'center',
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
  const previewQuery = trpc.filesystemRouter.readFileBinary.useQuery({ path: file.path }, { enabled: !file.isDirectory, retry: false });
  const dataUrl = previewQuery.data ? `data:${previewQuery.data.mimeType};base64,${previewQuery.data.base64}` : null;
  const textPreview = useMemo(() => {
    if (!previewQuery.data || !isTextPreview(file.name, previewQuery.data.mimeType)) return null;
    try {
      return decodeBase64Text(previewQuery.data.base64);
    } catch {
      return null;
    }
  }, [file.name, previewQuery.data]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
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
    <div style={overlayStyle} role="dialog" aria-modal="true" aria-label={`Pré-visualização de ${file.name}`}>
      <button type="button" aria-label="Fechar pré-visualização" onClick={onClose} style={backdropStyle} />
      <div style={modalStyle}>
        <div style={headerStyle}>
          <Icon name="File" size="md" style={{ color: 'var(--lk-accent)' }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 650, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {file.name}
            </div>
            <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {formatBytes(file.size)} · {previewQuery.data?.mimeType ?? file.mimeHint ?? 'tipo desconhecido'}
            </div>
          </div>
          <Button variant="default" size="sm" onClick={() => void handleOpenInApp()} leftIcon={<Icon name="Arrow" size="sm" />}>
            Abrir no app
          </Button>
          <Button variant="ghost" size="sm" iconOnly onClick={onClose} aria-label="Fechar">
            <Icon name="X" size="sm" />
          </Button>
        </div>

        <div style={contentStyle}>
          {previewQuery.isLoading && <div style={emptyStateStyle}>Carregando pré-visualização…</div>}
          {previewQuery.isError && (
            <div style={emptyStateStyle} role="alert">
              {previewQuery.error?.message ?? 'Não foi possível carregar o arquivo.'}
            </div>
          )}
          {openError && (
            <div role="alert" style={{ marginBottom: 10, color: 'var(--lk-fg-3)', fontSize: 12 }}>
              {openError}
            </div>
          )}
          {!previewQuery.isLoading && !previewQuery.isError && dataUrl && previewQuery.data?.mimeType.startsWith('image/') && (
            <img src={dataUrl} alt={file.name} style={{ display: 'block', maxWidth: '100%', maxHeight: '100%', margin: '0 auto', objectFit: 'contain' }} />
          )}
          {!previewQuery.isLoading && !previewQuery.isError && dataUrl && previewQuery.data?.mimeType === 'application/pdf' && (
            <iframe src={dataUrl} title={file.name} style={{ width: '100%', height: '100%', minHeight: 560, border: 0, background: 'white' }} />
          )}
          {!previewQuery.isLoading && !previewQuery.isError && dataUrl && previewQuery.data?.mimeType.startsWith('audio/') && (
            <div style={emptyStateStyle}>
              {/* biome-ignore lint/a11y/useMediaCaption: local previews do not have caption sidecars. */}
              <audio src={dataUrl} controls style={{ width: 'min(520px, 100%)' }} />
            </div>
          )}
          {!previewQuery.isLoading && !previewQuery.isError && dataUrl && previewQuery.data?.mimeType.startsWith('video/') && (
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
            !previewQuery.data?.mimeType.startsWith('image/') &&
            previewQuery.data?.mimeType !== 'application/pdf' &&
            !previewQuery.data?.mimeType.startsWith('audio/') &&
            !previewQuery.data?.mimeType.startsWith('video/') &&
            textPreview === null && (
              <div style={emptyStateStyle}>
                <div>
                  <Icon name="File" size="lg" style={{ color: 'var(--lk-fg-4)', marginBottom: 10 }} />
                  <div style={{ color: 'var(--lk-fg)', fontWeight: 600, marginBottom: 4 }}>{file.name}</div>
                  <div>{previewQuery.data?.mimeType ?? 'Arquivo binário'}</div>
                </div>
              </div>
            )}
        </div>
      </div>
    </div>
  );
}
