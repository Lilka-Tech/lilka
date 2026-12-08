import './memorySurfaces.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Grid } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryMigrationConflicts } from './MemoryMigrationConflicts';
import { MemoryTree } from './MemoryTree';

type Target = { scopeType: MemoryStoreScopeType; projectId: string | null };
export function NativeMemoryPanel({ target, editable }: { target: Target; editable: boolean }) {
  const utils = trpc.useUtils();
  const [path, setPath] = useState('memory.md');
  const [body, setBody] = useState('');
  const [title, setTitle] = useState('');
  const [newPath, setNewPath] = useState('');
  const [renamePath, setRenamePath] = useState('');
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [revision, setRevision] = useState(0);
  const [operationError, setOperationError] = useState<string | null>(null);
  const [pendingSelect, setPendingSelect] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [loadedPrincipal, setLoadedPrincipal] = useState<string | null>(null);
  const settings = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const principal = settings.data?.activeAccountId ?? settings.data?.id ?? null;
  const principalRef = useRef(principal);
  principalRef.current = principal;
  const identityGeneration = useRef({ principal, generation: 0 });
  if (identityGeneration.current.principal !== principal) {
    identityGeneration.current = { principal, generation: identityGeneration.current.generation + 1 };
  }
  const requestTarget = { ...target, ...(target.scopeType === MemoryStoreScopeType.USER && principal ? { expectedPrincipal: principal } : {}) };
  const identityReady = target.scopeType !== MemoryStoreScopeType.USER || Boolean(principal);
  const isCurrentRequest = (variables: { scopeType: MemoryStoreScopeType; expectedPrincipal?: string }) =>
    variables.scopeType !== MemoryStoreScopeType.USER || variables.expectedPrincipal === principalRef.current;
  const memories = trpc.memoryRouter.listMemories.useQuery({ ...requestTarget, offset, limit: 100 }, { enabled: identityReady, refetchInterval: 5000 });
  const search = trpc.memoryRouter.searchMemories.useQuery(
    { ...requestTarget, query, offset, limit: 100 },
    { enabled: identityReady && query.trim().length > 0, refetchInterval: 5000 },
  );
  const memory = trpc.memoryRouter.readMemory.useQuery({ ...requestTarget, path }, { enabled: identityReady, refetchInterval: 5000 });
  const migration = trpc.memoryRouter.previewMemoryMigration.useQuery(requestTarget, { enabled: identityReady, refetchInterval: 5000 });
  const status = trpc.memoryRouter.memorySyncStatus.useQuery(requestTarget, { enabled: identityReady, refetchInterval: 5000 });
  const injection = trpc.memoryRouter.queryPrincipalInjection.useQuery(requestTarget, { enabled: identityReady });
  const refresh = useCallback(async () => {
    await Promise.all([
      utils.memoryRouter.listMemories.invalidate(),
      utils.memoryRouter.readMemory.invalidate(),
      utils.memoryRouter.searchMemories.invalidate(),
      utils.memoryRouter.memorySyncStatus.invalidate(),
      utils.memoryRouter.queryPrincipalInjection.invalidate(),
      utils.memoryRouter.previewMemoryMigration.invalidate(),
    ]);
  }, [utils]);
  const write = trpc.memoryRouter.writeMemory.useMutation<{ generation: number }>({
    onMutate: () => ({ generation: identityGeneration.current.generation }),
    onSuccess: (_record, variables, context) => {
      if (!isCurrentRequest(variables) || context?.generation !== identityGeneration.current.generation) return;
      setDirty(false);
      void refresh();
    },
  });
  const remove = trpc.memoryRouter.deleteMemory.useMutation<{ generation: number }>({
    onMutate: () => ({ generation: identityGeneration.current.generation }),
    onSuccess: (_record, variables, context) => {
      if (!isCurrentRequest(variables) || context?.generation !== identityGeneration.current.generation) return;
      setPath('memory.md');
      setDirty(false);
      void refresh();
    },
  });
  const move = trpc.memoryRouter.moveMemory.useMutation<{ generation: number }>({
    onMutate: () => ({ generation: identityGeneration.current.generation }),
    onSuccess: (record, variables, context) => {
      if (!isCurrentRequest(variables) || context?.generation !== identityGeneration.current.generation) return;
      setPath(record.path);
      setRenamePath('');
      setDirty(false);
      void refresh();
    },
  });
  const sync = trpc.memoryRouter.syncMemories.useMutation({ onSuccess: () => void refresh() });
  const conflict = trpc.memoryRouter.resolveMemoryConflict.useMutation({ onSuccess: () => void refresh() });
  const resolveMigration = trpc.memoryRouter.resolveMemoryMigration.useMutation({ onSuccess: () => void refresh() });
  const updateInjection = trpc.memoryRouter.updatePrincipalInjection.useMutation({
    onSuccess: () => void refresh(),
  });
  useEffect(() => {
    if (dirty || memory.isLoading || memory.isError || (target.scopeType === MemoryStoreScopeType.USER && loadedPrincipal !== principal)) return;
    setBody(memory.data?.body ?? '');
    setTitle(memory.data?.title ?? '');
    setRevision(memory.data?.revision ?? 0);
  }, [memory.data, memory.isLoading, memory.isError, dirty, loadedPrincipal, principal, target.scopeType]);
  // The server owns account selection. Clear the shared query cache before showing a new account.
  useEffect(() => {
    if (target.scopeType !== MemoryStoreScopeType.USER || !principal) return;
    let active = true;
    setDirty(false);
    setPath('memory.md');
    setBody('');
    setTitle('');
    setRevision(0);
    setOffset(0);
    setQuery('');
    setOperationError(null);
    setLoadedPrincipal(null);
    void refresh().then(() => {
      if (active) setLoadedPrincipal(principal);
    });
    return () => {
      active = false;
    };
  }, [principal, target.scopeType, refresh]);
  const records = query.trim() ? search.data?.records : memories.data?.records;
  const enabled = injection.data?.enabled;
  const configurationConflict = injection.data?.configurationConflict ?? migration.data?.configurationConflict;
  const total = (query.trim() ? search.data?.total : memories.data?.total) ?? 0;
  const busy = write.isPending || remove.isPending || move.isPending;
  const error =
    settings.error ??
    memories.error ??
    search.error ??
    memory.error ??
    status.error ??
    write.error ??
    remove.error ??
    move.error ??
    sync.error ??
    conflict.error ??
    injection.error ??
    updateInjection.error ??
    migration.error ??
    resolveMigration.error;
  const applySelect = (next: string) => {
    setDirty(false);
    setPath(next);
    setRenamePath('');
  };
  const select = (next: string) => {
    if (busy) return;
    if (dirty) {
      setPendingSelect(next);
      return;
    }
    applySelect(next);
  };
  if (target.scopeType === MemoryStoreScopeType.USER && (!principal || loadedPrincipal !== principal)) {
    return <InlineStatus tone={settings.isError ? 'error' : undefined}>{settings.error?.message ?? t('memory.native.loading')}</InlineStatus>;
  }
  return (
    <section aria-busy={busy} className="memory-surface" style={{ display: 'grid', gap: 18 }}>
      <header className="memory-native-header">
        <strong>{target.scopeType === MemoryStoreScopeType.USER ? t('memory.native.private') : t('memory.native.shared')}</strong>
        {target.scopeType === MemoryStoreScopeType.USER && (
          <span>{settings.data?.activeAccountName || settings.data?.localDisplayName || t('memory.native.offline')}</span>
        )}
        <label>
          <input
            type="checkbox"
            checked={enabled ?? true}
            disabled={!editable || enabled == null || updateInjection.isPending}
            onChange={(event) => updateInjection.mutate({ ...requestTarget, enabled: event.target.checked })}
          />{' '}
          {t('memory.native.inject')}
        </label>
      </header>
      {configurationConflict?.pending && (
        <section className="memory-feature">
          <strong>{t('memory.native.reviewInjection')}</strong>
          <p>{t('memory.native.reviewInjectionHelp')}</p>
          <ul>
            {configurationConflict.disabledAgents.map((agent) => (
              <li key={agent.id}>{agent.name}</li>
            ))}
          </ul>
          {editable && (
            <div className="memory-actions">
              <Button
                size="sm"
                disabled={updateInjection.isPending || enabled == null}
                onClick={() => updateInjection.mutate({ ...requestTarget, enabled: enabled ?? true })}
              >
                {t('memory.native.confirmInjection')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={updateInjection.isPending}
                onClick={() => updateInjection.mutate({ ...requestTarget, enabled: false })}
              >
                {t('memory.native.disableInjection')}
              </Button>
            </div>
          )}
        </section>
      )}
      <MemoryMigrationConflicts
        files={migration.data?.files ?? []}
        editable={editable}
        pending={resolveMigration.isPending}
        onResolve={async (item) => {
          setOperationError(null);
          try {
            const saved = await utils.memoryRouter.readMemory.fetch({ ...requestTarget, path: item.path });
            resolveMigration.mutate({ ...requestTarget, path: item.path, source: item.source, digest: item.digest, expectedRevision: saved?.revision ?? 0 });
          } catch (error) {
            setOperationError(error instanceof Error ? error.message : String(error));
          }
        }}
      />
      <Text as="div" size={12} style={{ overflowWrap: 'anywhere' }}>
        {t('memory.native.copy')}:{' '}
        {status.data?.root ?? (status.data && !status.data.enabled ? t('memory.native.copyDisabled') : t('memory.native.unavailable'))}
      </Text>
      <InlineStatus>
        {status.data
          ? status.data.enabled
            ? t('memory.native.pending', { count: status.data.pending })
            : t('memory.native.disabled')
          : t('memory.native.loading')}
      </InlineStatus>
      {editable && (
        <Button size="sm" variant="ghost" disabled={sync.isPending || !status.data?.enabled} onClick={() => sync.mutate(requestTarget)}>
          {t('memory.native.sync')}
        </Button>
      )}
      {status.data?.errors.map((message) => (
        <InlineStatus key={message} tone="error">
          {message}
        </InlineStatus>
      ))}
      {status.data?.conflicts.map((item) => (
        <div key={item.path} className="memory-feature">
          <strong>
            {t('memory.native.conflict')}: {item.path}
          </strong>
          <details>
            <summary>{t('memory.native.compare')}</summary>
            <pre style={{ whiteSpace: 'pre-wrap' }}>
              {`${t('memory.native.database')}
${item.database?.body ?? t('memory.native.deleted')}

${t('memory.native.file')}
${item.file?.replace(/^<!-- lilka-memory-v1 [^\n]* -->\r?\n/, '') ?? t('memory.native.deleted')}`}
            </pre>
          </details>
          {editable && (
            <div className="memory-actions">
              <Button
                size="sm"
                disabled={conflict.isPending}
                onClick={() => conflict.mutate({ ...requestTarget, path: item.path, resolution: 'database', expectedRevision: item.database?.revision ?? 0 })}
              >
                {t('memory.native.keepDatabase')}
              </Button>
              <Button
                size="sm"
                disabled={conflict.isPending}
                onClick={() => conflict.mutate({ ...requestTarget, path: item.path, resolution: 'file', expectedRevision: item.database?.revision ?? 0 })}
              >
                {t('memory.native.keepFile')}
              </Button>
            </div>
          )}
        </div>
      ))}
      <input
        className="lk-input"
        type="search"
        aria-label={t('memory.native.search')}
        placeholder={t('memory.native.search')}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setOffset(0);
        }}
      />
      <div className="memory-editor-layout">
        <div>
          <MemoryTree records={records ?? []} selectedPath={path} onSelect={select} disabled={busy} />
          {total > 100 && (
            <div>
              <Button size="sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 100))}>
                {t('memory.native.previous')}
              </Button>
              <Button size="sm" disabled={offset + 100 >= total} onClick={() => setOffset(offset + 100)}>
                {t('memory.native.next')}
              </Button>
            </div>
          )}
        </div>
        <Grid gap={8}>
          <strong style={{ overflowWrap: 'anywhere' }}>{path}</strong>
          {memory.isLoading ? (
            <InlineStatus>{t('memory.native.loading')}</InlineStatus>
          ) : (
            <>
              {!memory.data && !memory.isError && <InlineStatus>{t('memory.native.empty')}</InlineStatus>}
              <input
                className="lk-input"
                aria-label={t('memory.native.title')}
                placeholder={t('memory.native.title')}
                value={title}
                readOnly={!editable || busy}
                onChange={(event) => {
                  setTitle(event.target.value);
                  setDirty(true);
                }}
              />
              <textarea
                className="lk-input"
                aria-label={t('memory.native.body')}
                value={body}
                readOnly={!editable || busy}
                rows={14}
                style={{ fontFamily: 'monospace', resize: 'vertical' }}
                onChange={(event) => {
                  setBody(event.target.value);
                  setDirty(true);
                }}
              />
              {editable && (
                <div className="memory-actions">
                  <Button
                    size="sm"
                    disabled={busy || memory.isError || !dirty}
                    onClick={() => write.mutate({ ...requestTarget, path, body, title, expectedRevision: revision })}
                  >
                    {t('memory.native.save')}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy || !memory.data} onClick={() => setDeleteOpen(true)}>
                    {t('memory.native.delete')}
                  </Button>
                </div>
              )}
              {editable && path !== 'memory.md' && memory.data && (
                <div className="memory-actions">
                  <input
                    className="lk-input"
                    aria-label={t('memory.native.rename')}
                    placeholder={t('memory.pathExample')}
                    value={renamePath}
                    disabled={busy}
                    onChange={(event) => setRenamePath(event.target.value)}
                  />
                  <Button
                    size="sm"
                    disabled={busy || dirty || !renamePath.trim()}
                    onClick={() => move.mutate({ ...requestTarget, path, toPath: renamePath, expectedRevision: revision })}
                  >
                    {t('memory.native.rename')}
                  </Button>
                </div>
              )}
            </>
          )}
        </Grid>
      </div>
      {editable && (
        <div className="memory-actions">
          <input
            className="lk-input"
            aria-label={t('memory.native.new')}
            placeholder={t('memory.pathExample')}
            value={newPath}
            disabled={busy}
            onChange={(event) => setNewPath(event.target.value)}
          />
          <Button
            size="sm"
            disabled={busy || !newPath.trim()}
            onClick={() => {
              select(newPath);
              setNewPath('');
            }}
          >
            {t('memory.native.new')}
          </Button>
        </div>
      )}
      {(error || operationError) && <InlineStatus tone="error">{operationError ?? error?.message}</InlineStatus>}
      <ConfirmDialog
        isOpen={pendingSelect !== null}
        title={path}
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
        title={path}
        message={t('memory.native.deleteConfirm')}
        confirmLabel={t('memory.native.delete')}
        isPending={remove.isPending}
        errorMessage={remove.error?.message ?? null}
        onConfirm={() => {
          if (memory.data) remove.mutate({ ...requestTarget, path, expectedRevision: revision });
          setDeleteOpen(false);
        }}
        onCancel={() => setDeleteOpen(false)}
      />
    </section>
  );
}
