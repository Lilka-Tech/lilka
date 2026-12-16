import './memorySurfaces.css';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { EditorialPanel, editorialStyles } from '@/client/lilka/components/ui/EditorialSurface';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Grid } from '@/client/lilka/components/ui/layout';
import { t } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryTree } from './MemoryTree';

type Target = { scopeType: MemoryStoreScopeType; projectId: string | null };

export function NativeMemoryPanel({ target, editable }: { target: Target; editable: boolean }) {
  const utils = trpc.useUtils();
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [content, setContent] = useState('');
  const [dirty, setDirty] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [newFilePath, setNewFilePath] = useState('');
  const [newFolderPath, setNewFolderPath] = useState('');
  const [pendingSelect, setPendingSelect] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [operationError, setOperationError] = useState<string | null>(null);

  const scopeTarget = useMemo(
    () =>
      target.scopeType === MemoryStoreScopeType.USER
        ? ({ scope: 'user' as const } as const)
        : ({ scope: 'project' as const, projectId: target.projectId ?? undefined } as const),
    [target.projectId, target.scopeType],
  );

  const scopeReady = target.scopeType === MemoryStoreScopeType.USER || Boolean(target.projectId);

  const treeQuery = trpc.memoryRouter.listMemoryDirectoryTree.useQuery(scopeTarget, {
    enabled: scopeReady,
    refetchInterval: 5_000,
  });

  const fileQuery = trpc.memoryRouter.readMemoryFile.useQuery(
    { ...scopeTarget, relativePath: selectedPath ?? 'memory.md' },
    {
      enabled: scopeReady && Boolean(selectedPath),
      refetchInterval: 5_000,
    },
  );

  const refresh = useCallback(async () => {
    await Promise.all([utils.memoryRouter.listMemoryDirectoryTree.invalidate(), utils.memoryRouter.readMemoryFile.invalidate()]);
  }, [utils]);

  const writeFileMutation = trpc.memoryRouter.writeMemoryFile.useMutation({
    onSuccess: () => {
      setDirty(false);
      setOperationError(null);
      void refresh();
    },
    onError: (err) => setOperationError(err.message),
  });

  const createFolderMutation = trpc.memoryRouter.createMemoryDirectory.useMutation({
    onSuccess: () => {
      setNewFolderPath('');
      setOperationError(null);
      void refresh();
    },
    onError: (err) => setOperationError(err.message),
  });

  const deleteEntryMutation = trpc.memoryRouter.deleteMemoryEntry.useMutation({
    onSuccess: () => {
      setSelectedPath(null);
      setContent('');
      setDirty(false);
      setDeleteOpen(false);
      setOperationError(null);
      void refresh();
    },
    onError: (err) => setOperationError(err.message),
  });

  useEffect(() => {
    if (!selectedPath) {
      setContent('');
      setDirty(false);
      return;
    }
    if (dirty || fileQuery.isLoading || fileQuery.isError) return;
    setContent(fileQuery.data?.content ?? '');
  }, [dirty, fileQuery.data, fileQuery.isError, fileQuery.isLoading, selectedPath]);

  const busy = writeFileMutation.isPending || createFolderMutation.isPending || deleteEntryMutation.isPending;

  const applySelect = (nextPath: string) => {
    setDirty(false);
    setOperationError(null);
    setSelectedPath(nextPath);
  };

  const handleSelect = (nextPath: string) => {
    if (busy) return;
    if (dirty && nextPath !== selectedPath) {
      setPendingSelect(nextPath);
      return;
    }
    applySelect(nextPath);
  };

  const handleCreateFile = () => {
    const normalized = newFilePath.trim().replace(/^\/+/, '');
    if (!normalized) return;
    const withExt = normalized.includes('.') ? normalized : `${normalized}.md`;
    setNewFilePath('');
    setContent('');
    setDirty(true);
    setSelectedPath(withExt);
  };

  const handleCreateFolder = () => {
    const normalized = newFolderPath.trim().replace(/^\/+|\/+$/g, '');
    if (!normalized) return;
    createFolderMutation.mutate({ ...scopeTarget, relativePath: normalized });
  };

  const rootSubtitle = treeQuery.data?.root ?? (target.scopeType === MemoryStoreScopeType.USER ? '~/.agents/memories' : '.agents/memories');
  const entries = treeQuery.data?.entries ?? [];
  const error = treeQuery.error ?? fileQuery.error;

  return (
    <EditorialPanel
      eyebrow="DotAgents · .agents/memories/"
      title={target.scopeType === MemoryStoreScopeType.USER ? t('memory.native.private') : t('memory.native.shared')}
      description={<span className={editorialStyles.scopePath}>{rootSubtitle}</span>}
    >
      <div aria-busy={busy} className="memory-panel-body">
        <input
          className="lk-input"
          type="search"
          aria-label={t('memory.native.search')}
          placeholder={t('memory.dotagents.filterPlaceholder')}
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
        />

        <div className="memory-editor-layout">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {treeQuery.isLoading && entries.length === 0 ? (
              <InlineStatus>{t('memory.native.loading')}</InlineStatus>
            ) : (
              <MemoryTree entries={entries} selectedPath={selectedPath} onSelect={handleSelect} disabled={busy} searchQuery={searchQuery} />
            )}

            {editable ? (
              <Grid gap={6}>
                <div className="memory-actions">
                  <input
                    className="lk-input"
                    aria-label={t('memory.dotagents.newFileAria')}
                    placeholder={t('memory.dotagents.newFilePlaceholder')}
                    value={newFilePath}
                    disabled={busy}
                    onChange={(event) => setNewFilePath(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') handleCreateFile();
                    }}
                  />
                  <Button size="sm" variant="default" disabled={busy || !newFilePath.trim()} onClick={handleCreateFile}>
                    <Icon name="File" size="sm" /> {t('dotagents.common.file')}
                  </Button>
                </div>
                <div className="memory-actions">
                  <input
                    className="lk-input"
                    aria-label={t('memory.dotagents.newFolderAria')}
                    placeholder={t('memory.dotagents.newFolderPlaceholder')}
                    value={newFolderPath}
                    disabled={busy}
                    onChange={(event) => setNewFolderPath(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') handleCreateFolder();
                    }}
                  />
                  <Button size="sm" variant="ghost" disabled={busy || !newFolderPath.trim()} onClick={handleCreateFolder}>
                    <Icon name="Folder" size="sm" /> {t('history.controls.kind.folder')}
                  </Button>
                </div>
              </Grid>
            ) : null}
          </div>

          <Grid gap={8}>
            {!selectedPath ? (
              <EmptyState
                icon="File"
                density="inline"
                title={t('memory.dotagents.selectFileTitle')}
                description={t('memory.dotagents.selectFileDescription')}
              />
            ) : (
              <>
                <strong className={editorialStyles.mono} style={{ overflowWrap: 'anywhere' }}>
                  {selectedPath}
                </strong>
                {fileQuery.isLoading ? (
                  <InlineStatus>{t('memory.native.loading')}</InlineStatus>
                ) : (
                  <>
                    {!fileQuery.data && !fileQuery.isError ? (
                      <InlineStatus compact>
                        {t('memory.dotagents.newFileUnsavedHint')}
                        {selectedPath}.
                      </InlineStatus>
                    ) : null}
                    <textarea
                      className="lk-input"
                      aria-label={t('memory.native.body')}
                      value={content}
                      readOnly={!editable || busy}
                      rows={16}
                      style={{ fontFamily: 'var(--lk-ff-mono)', resize: 'vertical' }}
                      onChange={(event) => {
                        setContent(event.target.value);
                        setDirty(true);
                      }}
                    />
                    {editable ? (
                      <div className="memory-actions">
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={busy || (!dirty && Boolean(fileQuery.data))}
                          onClick={() => writeFileMutation.mutate({ ...scopeTarget, relativePath: selectedPath, content })}
                        >
                          {t('memory.native.save')}
                        </Button>
                        <Button size="sm" variant="ghost" disabled={busy || !fileQuery.data} onClick={() => setDeleteOpen(true)}>
                          {t('memory.native.delete')}
                        </Button>
                      </div>
                    ) : null}
                  </>
                )}
              </>
            )}
          </Grid>
        </div>

        {error || operationError ? <InlineStatus tone="error">{operationError ?? error?.message}</InlineStatus> : null}

        <ConfirmDialog
          isOpen={pendingSelect !== null}
          title={selectedPath ?? ''}
          message={t('memory.native.discard')}
          variant="primary"
          onConfirm={() => {
            if (pendingSelect !== null) applySelect(pendingSelect);
            setPendingSelect(null);
          }}
          onCancel={() => setPendingSelect(null)}
        />
        <ConfirmDialog
          isOpen={deleteOpen}
          title={selectedPath ?? ''}
          message={t('memory.native.deleteConfirm')}
          confirmLabel={t('memory.native.delete')}
          isPending={deleteEntryMutation.isPending}
          errorMessage={deleteEntryMutation.error?.message ?? null}
          onConfirm={() => {
            if (selectedPath) {
              deleteEntryMutation.mutate({ ...scopeTarget, relativePath: selectedPath });
            }
          }}
          onCancel={() => setDeleteOpen(false)}
        />
      </div>
    </EditorialPanel>
  );
}
