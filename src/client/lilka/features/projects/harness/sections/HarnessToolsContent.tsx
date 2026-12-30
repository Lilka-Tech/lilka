import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { FormSelect } from '@/client/lilka/components/molecules/FormField/FormSelect';
import { EditorialListItem } from '@/client/lilka/components/ui/EditorialSurface';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Stack } from '@/client/lilka/components/ui/layout';
import { encodeDotAgentsPackId, encodeDotAgentsToolId } from '@/client/lilka/features/workshop/editors/tools/dotagentsToolId';
import { ToolEditorShell } from '@/client/lilka/features/workshop/editors/tools/ToolEditorShell';
import { ToolPackEditorShell } from '@/client/lilka/features/workshop/editors/tools/ToolPackEditorShell';
import { DOTAGENTS_TOOL_TEMPLATES, type DotAgentsToolTemplateId } from '@/client/lilka/features/workshop/editors/tools/tool-templates';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import { HarnessMasterDetail } from '../components/HarnessMasterDetail';
import type { HarnessResourceRouteProps } from '../HarnessLayout';
import styles from './HarnessToolsContent.module.css';

export function HarnessToolsContent({
  resourceId = null,
  editorSection = null,
  onSelectResource,
  onEditorSectionChange,
  toast,
}: Partial<HarnessResourceRouteProps> & { toast: HarnessResourceRouteProps['toast'] }) {
  const { scope } = useActiveProject();
  const projectId = scope?.projectId ?? '';
  const navigate = useNavigate();
  const utils = trpc.useUtils();
  const [params, setParams] = useSearchParams();
  const [localSection, setLocalSection] = useState<string>('overview');
  const [scopeFilter, setScopeFilter] = useState<'all' | 'user' | 'project'>('all');
  const [search, setSearch] = useState('');
  const [expandedPacks, setExpandedPacks] = useState<Record<string, boolean>>({});
  const [showTemplateBar, setShowTemplateBar] = useState(false);
  const [templateId, setTemplateId] = useState<DotAgentsToolTemplateId>('decisions');
  const [templateSlug, setTemplateSlug] = useState('');

  // Support both route param (`/resources/tools/:id/:section`) and legacy `?tool=` query param
  const selectedId = resourceId ?? params.get('tool');
  const activeSection = (onEditorSectionChange ? editorSection : localSection) ?? 'overview';

  const scopedQuery = trpc.toolRouter.listScopedTools.useQuery({ projectId: projectId || null }, { staleTime: 10_000 });

  const selectResource = (id: string | null, section?: string) => {
    if (params.has('tool')) {
      const next = new URLSearchParams(params);
      next.delete('tool');
      setParams(next, { replace: true });
    }
    if (onSelectResource) {
      onSelectResource(id || null, section);
    } else if (id) {
      const next = new URLSearchParams(params);
      next.set('tool', id);
      setParams(next, { replace: true });
    }
  };

  const changeSection = (nextSection: string) => {
    if (onEditorSectionChange) {
      onEditorSectionChange(nextSection);
    } else {
      setLocalSection(nextSection);
    }
  };

  const restoreDefaultTools = trpc.toolRouter.restoreDefaultTools.useMutation({
    onSuccess: (result) => {
      void utils.toolRouter.listScopedTools.invalidate();
      void utils.toolRouter.listOfficialPacks.invalidate();
      void utils.toolRouter.queryTools.invalidate();
      void utils.toolGroupRouter.queryToolGroups.invalidate();
      toast.showSuccess(`Tools padrão restauradas em ~/.agents/tools/ (${result.totalTools} tools).`);
    },
    onError: (error) => toast.showError(error.message),
  });

  const cloneAllToolsToProject = trpc.toolRouter.cloneAllGlobalToolsToProject.useMutation({
    onSuccess: (result) => {
      void utils.toolRouter.listScopedTools.invalidate();
      void utils.toolRouter.listProjectTools.invalidate();
      void utils.toolRouter.queryTools.invalidate();
      void utils.toolRouter.queryCapabilityCatalog.invalidate();
      toast.showSuccess(
        result.files > 0
          ? `${result.files} arquivo(s) de ${result.packs} pack(s) clonados de ~/.agents/tools/ para ./.agents/tools/.`
          : 'Todas as tools de referência de ~/.agents/tools/ já estão clonadas em ./.agents/tools/.',
      );
    },
    onError: (error) => toast.showError(error.message),
  });

  const saveTool = trpc.customToolRouter.saveTool.useMutation({
    onSuccess: (tool) => {
      void utils.customToolRouter.list.invalidate({ projectId });
      void utils.toolRouter.listScopedTools.invalidate();
      selectResource((tool as { ref: string }).ref, 'overview');
      toast.showSuccess(uiText('workshop.tool.created.configure.and.test.it.before.granting.access.e969d3'));
    },
    onError: (error) => toast.showError(error.message),
  });

  const saveToolPack = trpc.customToolRouter.savePack.useMutation({
    onSuccess: (pack) => {
      void utils.customToolRouter.list.invalidate({ projectId });
      void utils.toolRouter.listScopedTools.invalidate();
      selectResource(`pack:${(pack as { ref: string }).ref}`, 'overview');
      toast.showSuccess(uiText('workshop.tool.pack.created.with.an.initial.tool.2e9d4d'));
    },
    onError: (error) => toast.showError(error.message),
  });

  const saveDotAgentsTool = trpc.toolRouter.saveToolSource.useMutation({
    onSuccess: (saved) => {
      void utils.toolRouter.listScopedTools.invalidate();
      void utils.toolRouter.listProjectTools.invalidate();
      void utils.toolRouter.queryTools.invalidate();
      void utils.toolRouter.queryCapabilityCatalog.invalidate();
      setShowTemplateBar(false);
      setTemplateSlug('');
      selectResource(encodeDotAgentsToolId(saved.scope, saved.packSlug, saved.slug), 'overview');
      toast.showSuccess(uiText('tools.templates.createdToast', { value0: `${saved.packSlug}/${saved.slug}` }));
    },
    onError: (error) => toast.showError(error.message),
  });

  const handleCreateFromTemplate = () => {
    const spec = DOTAGENTS_TOOL_TEMPLATES.find((item) => item.id === templateId) ?? DOTAGENTS_TOOL_TEMPLATES[0];
    const cleanSlug = (templateSlug.trim() || `${spec.defaultSlug}_${crypto.randomUUID().slice(0, 4)}`)
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '');
    if (!cleanSlug) return;
    const scope = projectId ? ('project' as const) : ('user' as const);
    saveDotAgentsTool.mutate({
      scope,
      projectId: scope === 'project' ? projectId : null,
      packSlug: spec.defaultPack,
      slug: cleanSlug,
      source: spec.buildSource(cleanSlug, spec.defaultPack),
    });
  };

  const handleCreateTool = () => {
    if (!projectId || saveTool.isPending) return;
    const suffix = crypto.randomUUID().slice(0, 8);
    saveTool.mutate({
      projectId,
      approve: false,
      artifact: {
        schemaVersion: 1,
        type: 'tool',
        ref: `local.tool.${suffix}`,
        name: uiText('workshop.new.http.tool.02f0da'),
        runtimeName: `custom_tool_${suffix}`,
        description: uiText('workshop.describe.what.this.tool.does.84908c'),
        version: '0.1.0',
        inputSchema: { type: 'object', properties: {} },
        outputSchema: null,
        executor: {
          type: 'http',
          url: 'https://example.com',
          method: 'GET',
          headers: {},
          query: {},
          responseType: 'json',
        },
        permissions: {
          network: { hosts: ['example.com'], allowPrivate: false },
          filesystem: 'none',
          subprocess: false,
          secrets: [],
          limits: {},
        },
        compatibility: {
          platforms: ['darwin', 'linux', 'win32'],
          enforcement: {
            darwin: 'degraded',
            linux: 'degraded',
            win32: 'degraded',
          },
        },
        publisher: null,
        source: { type: 'local' },
      },
    });
  };

  const handleCreatePack = () => {
    if (!projectId || saveToolPack.isPending) return;
    const suffix = crypto.randomUUID().slice(0, 8);
    const tool = {
      schemaVersion: 1 as const,
      type: 'tool' as const,
      ref: `local.pack.${suffix}.tool`,
      name: uiText('components.initial.tool.156645'),
      runtimeName: `pack_tool_${suffix}`,
      description: uiText('components.configure.this.pack.s.first.tool.b250bc'),
      version: '0.1.0',
      inputSchema: { type: 'object', properties: {} },
      outputSchema: null,
      executor: {
        type: 'http' as const,
        url: 'https://example.com',
        method: 'GET' as const,
        headers: {},
        query: {},
        responseType: 'json' as const,
      },
      permissions: {
        network: { hosts: ['example.com'], allowPrivate: false },
        filesystem: 'none' as const,
        subprocess: false,
        secrets: [],
        limits: {},
      },
      compatibility: {
        platforms: ['darwin' as const, 'linux' as const, 'win32' as const],
        enforcement: {
          darwin: 'degraded' as const,
          linux: 'degraded' as const,
          win32: 'degraded' as const,
        },
      },
      publisher: null,
      source: { type: 'local' as const },
    };
    saveToolPack.mutate({
      projectId,
      artifact: {
        schemaVersion: 1,
        type: 'toolPack',
        ref: `local.pack.${suffix}`,
        name: uiText('workshop.new.tool.pack.9fe3eb'),
        description: uiText('components.describe.this.pack.s.purpose.713e38'),
        version: '0.1.0',
        tools: [tool],
        permissions: tool.permissions,
        compatibility: tool.compatibility,
        publisher: null,
      },
    });
  };

  const allTools = scopedQuery.data?.tools ?? [];
  const allPacks = scopedQuery.data?.packs ?? [];

  const groupedByPack = useMemo(() => {
    const term = search.trim().toLowerCase();
    const rawPacks = allPacks.filter((pack) => scopeFilter === 'all' || pack.scope === scopeFilter);
    const rawTools = allTools.filter((tool) => {
      if (scopeFilter !== 'all' && tool.scope !== scopeFilter) return false;
      if (!term) return true;
      const def = tool.definition as Record<string, unknown>;
      return `${tool.slug} ${String(def.name ?? '')} ${String(def.display_name ?? '')} ${String(def.description ?? '')} ${tool.packSlug ?? ''}`
        .toLowerCase()
        .includes(term);
    });

    const buckets = new Map<string, { key: string; slug: string; title: string; description: string; scope: 'user' | 'project'; tools: typeof rawTools }>();

    for (const pack of rawPacks) {
      const def = pack.definition as Record<string, unknown>;
      const key = `${pack.scope}:${pack.slug}`;
      buckets.set(key, {
        key,
        slug: pack.slug,
        title: String(def.name ?? pack.slug),
        description: String(def.description ?? ''),
        scope: pack.scope,
        tools: [],
      });
    }

    for (const tool of rawTools) {
      const key = `${tool.scope}:${tool.packSlug}`;
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = {
          key,
          slug: tool.packSlug,
          title: tool.packSlug,
          description: '',
          scope: tool.scope,
          tools: [],
        };
        buckets.set(key, bucket);
      }
      bucket.tools.push(tool);
    }

    return [...buckets.values()]
      .filter((bucket) => {
        if (!term) return true;
        return bucket.tools.length > 0 || `${bucket.title} ${bucket.slug} ${bucket.description}`.toLowerCase().includes(term);
      })
      .sort((a, b) => {
        if (a.scope !== b.scope) return a.scope === 'project' ? -1 : 1;
        return a.title.localeCompare(b.title);
      });
  }, [allPacks, allTools, scopeFilter, search]);

  const visibleToolCount = useMemo(() => groupedByPack.reduce((sum, bucket) => sum + bucket.tools.length, 0), [groupedByPack]);
  const hasSearchTerm = search.trim().length > 0;

  const isPackExpanded = (bucket: { key: string; scope: 'user' | 'project' }) => {
    if (hasSearchTerm) return true;
    const override = expandedPacks[bucket.key];
    if (override !== undefined) return override;
    return bucket.scope === 'project';
  };

  const allExpanded = groupedByPack.length > 0 && groupedByPack.every((bucket) => isPackExpanded(bucket));

  const togglePack = (bucket: { key: string; scope: 'user' | 'project' }) => {
    setExpandedPacks((prev) => {
      const current = prev[bucket.key] ?? bucket.scope === 'project';
      return { ...prev, [bucket.key]: !current };
    });
  };

  const toggleAllPacks = () => {
    const nextValue = !allExpanded;
    const nextState: Record<string, boolean> = {};
    for (const bucket of groupedByPack) {
      nextState[bucket.key] = nextValue;
    }
    setExpandedPacks(nextState);
  };

  const isPackSelection = Boolean(selectedId && (selectedId.startsWith('pack:') || selectedId.startsWith('dotpack:')));

  const listContent = scopedQuery.isLoading ? (
    <div style={{ padding: 10 }}>
      <InlineStatus icon="Refresh" compact>
        {uiText('harness.tools.loading')}
      </InlineStatus>
    </div>
  ) : scopedQuery.error ? (
    <EmptyState
      icon="X"
      title={uiText('connectors.error.8dba36')}
      description={scopedQuery.error.message}
      density="fill"
      tone="error"
      actions={[{ label: uiText('components.try.again.04fc24'), variant: 'secondary', onClick: () => void scopedQuery.refetch() }]}
    />
  ) : groupedByPack.length === 0 ? (
    <EmptyState
      icon="Tool"
      title={search ? 'Nenhuma tool encontrada' : 'Nenhuma tool instalada neste escopo'}
      description={
        search ? 'Ajuste a busca ou altere o filtro de escopo.' : 'Instale packs oficiais no Marketplace ou restaure as tools padrão em ~/.agents/tools/.'
      }
      density="fill"
      actions={[
        { label: 'Abrir Marketplace', variant: 'primary', onClick: () => navigate('/console/market') },
        {
          label: 'Restaurar padrão',
          variant: 'secondary',
          onClick: () => restoreDefaultTools.mutate({ overwriteExisting: false }),
        },
      ]}
    />
  ) : (
    <div className={styles.groupsList}>
      {groupedByPack.map((bucket) => {
        const packId = encodeDotAgentsPackId(bucket.scope, bucket.slug);
        const expanded = isPackExpanded(bucket);
        const isSelectedPack = selectedId === packId;
        return (
          <section key={bucket.key} className={styles.packGroup} data-tool-pack-group={bucket.slug}>
            <div className={[styles.packHeader, isSelectedPack ? styles.packHeaderActive : ''].filter(Boolean).join(' ')}>
              <button type="button" className={styles.packToggle} aria-expanded={expanded} onClick={() => togglePack(bucket)}>
                <span className={styles.packChevron} aria-hidden="true">
                  <Icon name={expanded ? 'Chev' : 'ChevR'} size="sm" />
                </span>
                <div className={styles.packInfo}>
                  <div className={styles.packTitleRow}>
                    <span className={styles.packTitle}>{bucket.title}</span>
                    <span className={styles.packCount}>{bucket.tools.length}</span>
                  </div>
                  <span className={styles.packMeta}>{`.agents/tools/${bucket.slug}/`}</span>
                </div>
              </button>
              <div className={styles.packHeaderRight}>
                <Chip tone={bucket.scope === 'project' ? 'ok' : 'accent'}>{bucket.scope === 'project' ? './.agents' : '~/.agents (Ref)'}</Chip>
                <button
                  type="button"
                  className={styles.packOpenBtn}
                  aria-label={uiText('harness.tools.openPackAria', { name: bucket.title })}
                  title={uiText('harness.tools.openPackAria', { name: bucket.title })}
                  onClick={() => selectResource(packId, 'overview')}
                >
                  <Icon name="Settings" size="sm" />
                </button>
              </div>
            </div>
            {expanded ? (
              <div className={styles.packBody}>
                {bucket.tools.map((tool) => {
                  const def = tool.definition as Record<string, unknown>;
                  const id = encodeDotAgentsToolId(tool.scope, tool.packSlug, tool.slug);
                  const enabled = def.enabled !== false;
                  const metaParts = [
                    String(def.kind ?? def.runtime ?? 'builtin'),
                    tool.overridesGlobal ? 'override' : null,
                    tool.overriddenByProject ? 'sobrescrita' : null,
                    !enabled ? 'desabilitada' : null,
                  ].filter(Boolean);
                  return (
                    <div key={id} className={styles.toolCard}>
                      <EditorialListItem
                        active={selectedId === id}
                        title={String(def.display_name ?? def.name ?? tool.slug)}
                        meta={metaParts.join(' · ')}
                        right={
                          !enabled ? (
                            <Chip tone="run">{uiText('common.off')}</Chip>
                          ) : tool.overridesGlobal ? (
                            <Chip tone="accent">{uiText('common.override')}</Chip>
                          ) : undefined
                        }
                        onClick={() => selectResource(id, 'overview')}
                      />
                    </div>
                  );
                })}
              </div>
            ) : null}
          </section>
        );
      })}
    </div>
  );

  const detailContent = selectedId ? (
    isPackSelection ? (
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        <ToolPackEditorShell
          packRef={selectedId.startsWith('pack:') ? selectedId.slice(5) : selectedId}
          projectId={projectId}
          onSelectResource={(nextId) => selectResource(nextId || null)}
          toast={toast}
        />
      </div>
    ) : (
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'auto' }}>
        <ToolEditorShell
          toolRef={selectedId}
          section={activeSection}
          projectId={projectId}
          toast={toast}
          onSectionChange={changeSection}
          onSelectResource={(nextId) => selectResource(nextId || null)}
        />
      </div>
    )
  ) : (
    <EmptyState
      icon="Tool"
      density="fill"
      title={uiText('harness.tools.selectTitle')}
      description={uiText('harness.tools.selectDescription')}
      actions={[
        { label: uiText('workshop.create.65fcd4', { value0: 'Tool' }), variant: 'primary', onClick: handleCreateTool },
        { label: 'Marketplace', variant: 'secondary', onClick: () => navigate('/console/market') },
      ]}
    />
  );

  return (
    <div className={selectedId ? styles.workspaceEditor : styles.workspace} data-harness-tools-workspace>
      <HarnessMasterDetail
        listTitle={uiText('console.tools.1edaef')}
        count={visibleToolCount}
        headerActions={
          <>
            {projectId ? (
              <Button
                size="sm"
                variant="ghost"
                iconOnly
                onClick={() => cloneAllToolsToProject.mutate({ projectId, overwriteExisting: false })}
                disabled={cloneAllToolsToProject.isPending}
                aria-label={uiText('harness.tools.cloneReferenceAria')}
                title={uiText('harness.tools.cloneReferenceAria')}
              >
                <Icon name="FolderImport" size="sm" />
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              iconOnly
              onClick={() => restoreDefaultTools.mutate({ overwriteExisting: false })}
              disabled={restoreDefaultTools.isPending}
              aria-label={uiText('harness.tools.restoreDefaults')}
              title={uiText('harness.tools.restoreDefaults')}
            >
              <Icon name="Refresh" size="sm" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              iconOnly
              onClick={() => navigate('/console/market')}
              aria-label={uiText('common.marketplace')}
              title={uiText('common.marketplace')}
            >
              <Icon name="Market" size="sm" />
            </Button>
            <Button
              size="sm"
              variant={showTemplateBar ? 'primary' : 'ghost'}
              iconOnly
              onClick={() => setShowTemplateBar((prev) => !prev)}
              aria-label={uiText('tools.templates.newTsToolAria')}
              title={uiText('tools.templates.newTsToolAria')}
            >
              <Icon name="Sparkles" size="sm" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              iconOnly
              onClick={handleCreatePack}
              disabled={saveToolPack.isPending}
              aria-label={uiText('workshop.create.tool.pack.85fdd4')}
              title={uiText('workshop.create.tool.pack.85fdd4')}
            >
              <Icon name="Tool" size="sm" />
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={handleCreateTool}
              disabled={saveTool.isPending}
              aria-label={uiText('workshop.create.65fcd4', { value0: 'Tool' })}
              title={uiText('workshop.create.65fcd4', { value0: 'Tool' })}
            >
              <Icon name="Plus" size="sm" /> {uiText('ui.new.b73f28')}
            </Button>
          </>
        }
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder={uiText('harness.tools.searchPlaceholder')}
        searchAriaLabel={uiText('harness.tools.searchLabel')}
        filterSlot={
          <Stack gap={6}>
            <div className={styles.filterRow}>
              <FormSelect
                aria-label={uiText('harness.tools.scopeFilterLabel')}
                value={scopeFilter}
                onChange={(e) => setScopeFilter(e.target.value as 'all' | 'user' | 'project')}
              >
                <option value="all">{uiText('harness.common.allScopes', { count: allTools.length })}</option>
                <option value="user">{uiText('harness.tools.scopeGlobal')}</option>
                <option value="project">{uiText('harness.tools.scopeProject')}</option>
              </FormSelect>
              {groupedByPack.length > 0 && !hasSearchTerm ? (
                <Button size="sm" variant="ghost" onClick={toggleAllPacks}>
                  {allExpanded ? uiText('harness.tools.collapseAll') : uiText('harness.tools.expandAll')}
                </Button>
              ) : null}
            </div>
            {showTemplateBar ? (
              <Stack gap={6} style={{ padding: 8, borderRadius: 'var(--lk-r-sm)', border: '1px solid var(--lk-border)', background: 'var(--lk-bg-2)' }}>
                <FormSelect
                  aria-label={uiText('tools.templates.selectLabel')}
                  value={templateId}
                  onChange={(e) => setTemplateId(e.target.value as DotAgentsToolTemplateId)}
                >
                  {DOTAGENTS_TOOL_TEMPLATES.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {uiText(tpl.labelKey as never)}
                    </option>
                  ))}
                </FormSelect>
                <input
                  className="lk-input lk-control-compact"
                  aria-label={uiText('tools.templates.slugPlaceholder')}
                  placeholder={uiText('tools.templates.slugPlaceholder')}
                  value={templateSlug}
                  onChange={(e) => setTemplateSlug(e.target.value)}
                />
                <Button size="sm" variant="primary" disabled={saveDotAgentsTool.isPending} onClick={handleCreateFromTemplate}>
                  {saveDotAgentsTool.isPending ? uiText('tools.templates.creating') : uiText('tools.templates.createAction')}
                </Button>
              </Stack>
            ) : null}
          </Stack>
        }
        listAriaLabel={uiText('harness.tools.paneLabel')}
        listContent={listContent}
        detailContent={detailContent}
        hasSelection={Boolean(selectedId)}
        selectedId={selectedId}
        onClearSelection={() => selectResource(null)}
        switcherOptions={groupedByPack.flatMap((bucket) => [
          { id: encodeDotAgentsPackId(bucket.scope, bucket.slug), label: `${bucket.title} (pack)` },
          ...bucket.tools.map((tool) => ({
            id: encodeDotAgentsToolId(tool.scope, tool.packSlug, tool.slug),
            label: `${bucket.slug}/${tool.slug}`,
          })),
        ])}
        onSwitchSelection={(id) => selectResource(id, 'overview')}
      />
    </div>
  );
}
