import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { FormField } from '@/client/lilka/components/molecules/FormField/FormField';
import { FormSelect } from '@/client/lilka/components/molecules/FormField/FormSelect';
import { EditorialBadge, EditorialListItem, editorialStyles } from '@/client/lilka/components/ui/EditorialSurface';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { DotAgentsToolEditor } from '@/client/lilka/features/workshop/editors/tools/DotAgentsToolEditor';
import { encodeDotAgentsToolId } from '@/client/lilka/features/workshop/editors/tools/dotagentsToolId';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import { Grid, Inline, Stack } from '@/client/lilka/components/ui/layout';

interface HarnessToolsContentProps {
  toast: {
    showSuccess: (msg: string) => void;
    showInfo: (msg: string) => void;
    showError: (msg: string) => void;
  };
}

export function HarnessToolsContent({ toast }: HarnessToolsContentProps) {
  const { scope } = useActiveProject();
  const projectId = scope?.projectId ?? '';
  const navigate = useNavigate();
  const utils = trpc.useUtils();
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('tool');
  const [scopeFilter, setScopeFilter] = useState<'all' | 'user' | 'project'>('all');
  const [search, setSearch] = useState('');

  const scopedQuery = trpc.toolRouter.listScopedTools.useQuery({ projectId: projectId || null }, { staleTime: 10_000 });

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

  const allTools = scopedQuery.data?.tools ?? [];
  const allPacks = scopedQuery.data?.packs ?? [];

  const packNameByKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const pack of allPacks) {
      const def = pack.definition as Record<string, unknown>;
      map.set(`${pack.scope}:${pack.slug}`, String(def.name ?? pack.slug));
    }
    return map;
  }, [allPacks]);

  const filteredTools = useMemo(() => {
    const term = search.trim().toLowerCase();
    return allTools.filter((tool) => {
      if (scopeFilter !== 'all' && tool.scope !== scopeFilter) return false;
      if (!term) return true;
      const def = tool.definition as Record<string, unknown>;
      return `${tool.slug} ${String(def.name ?? '')} ${String(def.display_name ?? '')} ${String(def.description ?? '')} ${tool.packSlug ?? ''}`
        .toLowerCase()
        .includes(term);
    });
  }, [allTools, scopeFilter, search]);

  const groupedByPack = useMemo(() => {
    const buckets = new Map<string, { key: string; title: string; scope: 'user' | 'project'; tools: typeof filteredTools }>();
    for (const tool of filteredTools) {
      const packSlug = tool.packSlug ?? '__standalone__';
      const key = `${tool.scope}:${packSlug}`;
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = {
          key,
          title: packSlug === '__standalone__' ? 'Avulsas (.agents/tools/)' : (packNameByKey.get(`${tool.scope}:${packSlug}`) ?? packSlug),
          scope: tool.scope,
          tools: [],
        };
        buckets.set(key, bucket);
      }
      bucket.tools.push(tool);
    }
    return [...buckets.values()].sort((a, b) => {
      if (a.scope !== b.scope) return a.scope === 'project' ? -1 : 1;
      return a.title.localeCompare(b.title);
    });
  }, [filteredTools, packNameByKey]);

  const selectedTool = useMemo(
    () => allTools.find((tool) => encodeDotAgentsToolId(tool.scope, tool.packSlug, tool.slug) === selectedId) ?? null,
    [allTools, selectedId],
  );

  const selectTool = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('tool', id);
    else next.delete('tool');
    setParams(next, { replace: true });
  };

  return (
    <div className={editorialStyles.masterDetail}>
      <section className={editorialStyles.pane} aria-label={uiText('harness.tools.paneLabel')}>
        <div className={editorialStyles.paneHeader}>
          <div className={editorialStyles.panelTitleRow}>
            <span className={editorialStyles.paneTitle}>{uiText('console.tools.1edaef')}</span>
            <EditorialBadge mono>{filteredTools.length}</EditorialBadge>
          </div>
          <Inline gap={6} align="stretch">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => restoreDefaultTools.mutate({ overwriteExisting: false })}
              disabled={restoreDefaultTools.isPending}
              aria-label={uiText('harness.tools.restoreDefaults')}
              title={uiText('harness.tools.restoreDefaults')}
            >
              <Icon name="Refresh" size="sm" />
            </Button>
            <Button size="sm" variant="primary" onClick={() => navigate('/console/market')}>
              <Icon name="Market" size="sm" /> {uiText('common.marketplace')}
            </Button>
          </Inline>
        </div>

        <Grid gap={8} padding={10} style={{ borderBottom: '1px solid var(--lk-border)', background: 'var(--lk-bg)' }}>
          <FormField
            placeholder={uiText('harness.tools.searchPlaceholder')}
            aria-label={uiText('harness.tools.searchLabel')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <FormSelect
            aria-label={uiText('harness.tools.scopeFilterLabel')}
            value={scopeFilter}
            onChange={(e) => setScopeFilter(e.target.value as 'all' | 'user' | 'project')}
          >
            <option value="all">{uiText('harness.common.allScopes', { count: allTools.length })}</option>
            <option value="user">{uiText('harness.tools.scopeGlobal')}</option>
            <option value="project">{uiText('harness.tools.scopeProject')}</option>
          </FormSelect>
        </Grid>

        <div className={editorialStyles.paneBody} style={{ padding: 6, gap: 6 }}>
          {scopedQuery.isLoading ? (
            <div style={{ padding: 8 }}>
              <InlineStatus compact>{uiText('harness.tools.loading')}</InlineStatus>
            </div>
          ) : null}
          {scopedQuery.error ? (
            <div style={{ padding: 8 }}>
              <InlineStatus compact tone="error">
                {scopedQuery.error.message}
              </InlineStatus>
            </div>
          ) : null}
          {!scopedQuery.isLoading && !scopedQuery.error && filteredTools.length === 0 ? (
            <EmptyState
              icon="Tool"
              title={search ? 'Nenhuma tool encontrada' : 'Nenhuma tool instalada neste escopo'}
              description={
                search
                  ? 'Ajuste a busca ou altere o filtro de escopo.'
                  : 'Instale packs oficiais no Marketplace ou restaure as tools padrão em ~/.agents/tools/.'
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
          ) : null}

          {groupedByPack.map((bucket) => (
            <Stack key={bucket.key} gap={2}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '6px 8px 2px',
                  fontSize: 10.5,
                  fontWeight: 700,
                  letterSpacing: '0.03em',
                  color: 'var(--lk-fg-3)',
                }}
              >
                <span>{bucket.title}</span>
                <EditorialBadge tone={bucket.scope === 'project' ? 'ok' : 'neutral'}>{bucket.scope === 'project' ? 'Projeto' : '~/.agents'}</EditorialBadge>
              </div>
              {bucket.tools.map((tool) => {
                const def = tool.definition as Record<string, unknown>;
                const id = encodeDotAgentsToolId(tool.scope, tool.packSlug, tool.slug);
                const enabled = def.enabled !== false;
                const metaParts = [
                  String(def.kind ?? 'builtin'),
                  tool.overridesGlobal ? 'override' : null,
                  tool.overriddenByProject ? 'sobrescrita' : null,
                  !enabled ? 'desabilitada' : null,
                ].filter(Boolean);
                return (
                  <EditorialListItem
                    key={id}
                    active={selectedId === id}
                    title={String(def.display_name ?? def.name ?? tool.slug)}
                    meta={metaParts.join(' · ')}
                    right={
                      !enabled ? (
                        <EditorialBadge tone="warn">{uiText('common.off')}</EditorialBadge>
                      ) : tool.overridesGlobal ? (
                        <EditorialBadge tone="accent">{uiText('common.override')}</EditorialBadge>
                      ) : undefined
                    }
                    onClick={() => selectTool(id)}
                  />
                );
              })}
            </Stack>
          ))}
        </div>
      </section>

      <section className={editorialStyles.pane}>
        {selectedTool ? (
          <div className={editorialStyles.paneBody} style={{ padding: 16 }}>
            <DotAgentsToolEditor
              tool={selectedTool}
              projectId={projectId || null}
              toast={toast}
              onSelectTool={(nextId) => selectTool(nextId)}
              onDeleted={() => selectTool(null)}
              embedded
            />
          </div>
        ) : (
          <EmptyState
            icon="Tool"
            density="fill"
            title={uiText('harness.tools.selectTitle')}
            description={uiText('harness.tools.selectDescription')}
            actions={[
              { label: 'Instalar packs no Marketplace', variant: 'primary', onClick: () => navigate('/console/market') },
              { label: 'Abrir no Workshop', variant: 'secondary', onClick: () => navigate(`/projects/${projectId}/harness/workshop/tools`) },
            ]}
          />
        )}
      </section>
    </div>
  );
}
