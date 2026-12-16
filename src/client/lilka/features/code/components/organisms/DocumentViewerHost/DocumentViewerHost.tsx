import { type CSSProperties, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useEditor } from '@/client/lilka/features/code/contexts/EditorContext';
import { buildWorkspaceAssetUrl } from '@/client/lilka/features/code/documents/useWorkspaceAssetUrl';
import { t as uiText } from '@/client/lilka/i18n';
import { trpcClient } from '@/client/lilka/service';
import { uint8ToBase64 } from '../../../documents/binary';
import { filesystemContent } from '../../../documents/filesystemContent';
import type { DocumentDescriptor, DocumentViewerContext, DocumentViewerStrategy } from '../../../documents/types';

const containerStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
  background: 'transparent',
};

const centerStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 24,
};

export interface DocumentViewerHostProps {
  path: string;
  descriptor: DocumentDescriptor;
  strategy: DocumentViewerStrategy;
  /** Workspace boundary root forwarded to filesystem + asset validation. */
  boundaryRoot?: string;
  isDirty: boolean;
  onDirtyChange: (dirty: boolean) => void;
  onOpenAsText: () => void;
  onSaved?: (path: string) => void;
}

type LoadState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'guard'; sizeBytes: number }
  | { status: 'ready'; data: string | ArrayBuffer | null }
  | { status: 'error'; message: string };

export function DocumentViewerHost({ path, descriptor, strategy, boundaryRoot, isDirty, onDirtyChange, onOpenAsText, onSaved }: DocumentViewerHostProps) {
  const { beginWrite } = useEditor();
  const [state, setState] = useState<LoadState>({ status: 'idle' });
  const [override, setOverride] = useState(false);

  const assetUrl = useMemo(() => buildWorkspaceAssetUrl(path, boundaryRoot), [path, boundaryRoot]);

  const needsPreload = strategy.loadMode === 'text' || strategy.loadMode === 'array-buffer' || strategy.loadMode === 'binary-base64';
  const inMemory = strategy.loadMode === 'array-buffer' || strategy.loadMode === 'binary-base64';

  useEffect(() => {
    setOverride(false);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      if (!needsPreload) {
        setState({ status: 'ready', data: null });
        return;
      }

      setState({ status: 'loading' });
      try {
        if (inMemory && strategy.maxRecommendedBytes && !override) {
          const stat = await trpcClient.filesystemRouter.getFileStat.query({ path, projectRoot: boundaryRoot });
          const size = typeof stat?.size === 'number' ? stat.size : 0;
          if (size > strategy.maxRecommendedBytes) {
            if (!cancelled) setState({ status: 'guard', sizeBytes: size });
            return;
          }
        }

        if (strategy.loadMode === 'text') {
          const content = await trpcClient.filesystemRouter.readFile.query({ path, projectRoot: boundaryRoot });
          const text = filesystemContent(content);
          if (!cancelled) setState({ status: 'ready', data: text });
          return;
        }

        if (strategy.loadMode === 'binary-base64') {
          const content = (await trpcClient.filesystemRouter.readFileBinary.query({ path, projectRoot: boundaryRoot })) as { base64?: string };
          const base64 = typeof content?.base64 === 'string' ? content.base64 : '';
          if (!cancelled) setState({ status: 'ready', data: base64 });
          return;
        }

        // array-buffer
        const response = await fetch(assetUrl);
        if (!response.ok) throw new Error(uiText('code.could.not.load.the.file.http.84a095', { value0: response.status }));
        const buffer = await response.arrayBuffer();
        if (!cancelled) setState({ status: 'ready', data: buffer });
      } catch (error) {
        if (!cancelled) setState({ status: 'error', message: error instanceof Error ? error.message : uiText('components.could.not.open.the.file.63f1dc') });
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [assetUrl, boundaryRoot, inMemory, needsPreload, override, path, strategy]);

  const save = useCallback(
    async (content: string) => {
      const endWrite = beginWrite();
      try {
        await trpcClient.filesystemRouter.writeFile.mutate({ path, content, projectRoot: boundaryRoot });
        onDirtyChange(false);
        window.dispatchEvent(new Event('lilka:code:refresh-git'));
        onSaved?.(path);
      } finally {
        endWrite();
      }
    },
    [beginWrite, boundaryRoot, onDirtyChange, onSaved, path],
  );

  const saveBinary = useCallback(
    async (bytes: Uint8Array) => {
      const endWrite = beginWrite();
      try {
        const base64 = uint8ToBase64(bytes);
        await trpcClient.filesystemRouter.writeFileBinary.mutate({ path, base64, projectRoot: boundaryRoot });
        onDirtyChange(false);
        window.dispatchEvent(new Event('lilka:code:refresh-git'));
        onSaved?.(path);
      } finally {
        endWrite();
      }
    },
    [beginWrite, boundaryRoot, onDirtyChange, onSaved, path],
  );

  const ai = useMemo<DocumentViewerContext['ai']>(
    () => ({
      addSelectionToChat: (text: string, label?: string) => {
        window.dispatchEvent(new CustomEvent('lilka:ai:add-to-chat', { detail: { text, uri: label ?? path } }));
      },
      compose: (prompt: string, options?: { attachmentPath?: string }) => {
        window.dispatchEvent(new CustomEvent('lilka:ai:compose', { detail: { prompt, attachmentPath: options?.attachmentPath } }));
      },
      attachToChat: (attachmentPath?: string) => {
        window.dispatchEvent(new CustomEvent('lilka:ai:compose', { detail: { attachmentPath: attachmentPath ?? path } }));
      },
    }),
    [path],
  );

  const ctx = useMemo<DocumentViewerContext>(
    () => ({
      descriptor,
      projectRoot: boundaryRoot,
      assetUrl,
      data: state.status === 'ready' ? state.data : null,
      editable: strategy.editable,
      isDirty,
      markDirty: onDirtyChange,
      save,
      saveBinary,
      requestOpenAsText: onOpenAsText,
      ai,
    }),
    [ai, assetUrl, boundaryRoot, descriptor, isDirty, onDirtyChange, onOpenAsText, save, saveBinary, state, strategy.editable],
  );

  if (state.status === 'loading' || state.status === 'idle') {
    return (
      <div style={containerStyle}>
        <div style={centerStyle}>
          <InlineStatus compact role="status" icon="Refresh">
            {uiText('code.loading.b41988')} {descriptor.name}.
          </InlineStatus>
        </div>
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div style={containerStyle}>
        <div style={centerStyle}>
          <EmptyState
            icon="Flag"
            tone="error"
            title={uiText('code.could.not.open.the.file.0d9aa3')}
            description={state.message}
            density="panel"
            actions={[
              { label: uiText('code.open.as.text.8222e3'), onClick: onOpenAsText },
              {
                label: uiText('components.download.aaf7c7'),
                variant: 'primary',
                onClick: () => window.open(buildWorkspaceAssetUrl(path, boundaryRoot, { download: true }), '_blank'),
              },
            ]}
          />
        </div>
      </div>
    );
  }

  if (state.status === 'guard') {
    const mb = (state.sizeBytes / (1024 * 1024)).toFixed(1);
    return (
      <div style={containerStyle}>
        <div style={centerStyle}>
          <EmptyState
            icon="HardDrive"
            tone="warning"
            title={uiText('code.large.file.eecde1')}
            description={uiText('code.this.file.is.mb.and.may.slow.down.52f053', { value0: mb })}
            density="panel"
            actions={[
              { label: uiText('components.load.anyway.e921d7'), variant: 'primary', onClick: () => setOverride(true) },
              {
                label: uiText('components.download.aaf7c7'),
                onClick: () => window.open(buildWorkspaceAssetUrl(path, boundaryRoot, { download: true }), '_blank'),
              },
            ]}
          />
        </div>
      </div>
    );
  }

  const StrategyComponent = strategy.component;
  return (
    <div style={containerStyle} data-selection-source={descriptor.path} data-selection-source-kind="file">
      <Suspense
        fallback={
          <div style={centerStyle}>
            <InlineStatus compact role="status" icon="Refresh">
              {uiText('code.loading.viewer.b3c82c')}
            </InlineStatus>
          </div>
        }
      >
        <StrategyComponent key={path} ctx={ctx} />
      </Suspense>
    </div>
  );
}
