import { lazy, Suspense, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { ConsoleBackButton, ConsoleCatalogGrid, type ConsoleCatalogGridItem } from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
import frame from '@/client/lilka/features/console/consolePageFrame.module.css';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { McpServer as McpDetails } from './McpEditorPanel';

const McpEditorPanel = lazy(() => import('./McpEditorPanel.js').then((module) => ({ default: module.McpEditorPanel })));

type McpServer = {
  id: string;
  name: string;
  transport: 'stdio' | 'streamable-http' | 'sse';
  command?: string | null;
  args?: string[] | null;
  url?: string | null;
  envData?: Record<string, string> | null;
  toolCount: number;
  isProjectShadow?: boolean;
  originCapabilityId?: string | null;
  originProjectId?: string | null;
};

function toGridItem(mcp: McpServer): ConsoleCatalogGridItem {
  const toolCount = mcp.toolCount;

  return {
    id: mcp.id,
    name: mcp.name,
    description: mcp.command ?? mcp.url ?? undefined,
    meta: `${mcp.transport} · ${toolCount} tools`,
    icon: 'Web',
    searchableText: mcp.command ?? '',
    badges: (
      <>
        <Chip>{uiText('console.cataloged.tools.f470d0')}</Chip>
        {mcp.isProjectShadow ? <Chip>{uiText('console.project.a29580')}</Chip> : null}
      </>
    ),
  };
}

export function McpLayout() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const utils = trpc.useUtils();
  const mcpsQuery = trpc.mcpRouter.queryMcpCatalog.useQuery(undefined);
  // Inventory events contain card metadata only; editor details load on selection.
  type McpList = NonNullable<(typeof mcpsQuery)['data']>;
  trpc.mcpRouter.subscribeMcpCatalog.useSubscription(undefined, {
    onData: (list) => {
      utils.mcpRouter.queryMcpCatalog.setData(undefined, list as unknown as McpList);
      if (selectedId) void utils.mcpRouter.queryMcpById.invalidate({ id: selectedId });
    },
  });
  const detailQuery = trpc.mcpRouter.queryMcpById.useQuery({ id: selectedId ?? '' }, { enabled: Boolean(selectedId) });
  const detail = detailQuery.data as unknown as McpDetails | undefined;
  const servers = (mcpsQuery.data ?? []) as unknown as McpServer[];

  const gridItems = useMemo(() => servers.map(toGridItem), [servers]);
  const selected = useMemo(() => servers.find((s) => s.id === selectedId) ?? null, [servers, selectedId]);
  const totalTools = useMemo(() => servers.reduce((acc, s) => acc + (s.toolCount ?? 0), 0), [servers]);
  const projectOverrideCount = useMemo(() => servers.filter((s) => s.isProjectShadow).length, [servers]);

  const openCreate = () => {
    setSelectedId(null);
    setIsCreating(true);
  };

  if (selectedId || isCreating) {
    return (
      <ContentShell
        breadcrumbs={['Console', 'MCP', isCreating ? uiText('console.new.server.6f83eb') : (selected?.name ?? detail?.name ?? '')]}
        title={isCreating ? uiText('console.new.mcp.server.66b601') : (selected?.name ?? detail?.name ?? '')}
        description={isCreating ? uiText('mcp.transport.description') : `${selected?.transport ?? 'stdio'} · ${selected?.toolCount ?? 0} tools`}
        icon="Web"
        headerActions={
          <ConsoleBackButton
            onClick={() => {
              setSelectedId(null);
              setIsCreating(false);
            }}
          />
        }
      >
        {detailQuery.isError && !isCreating ? <InlineStatus>{uiText('console.failed.to.load.mcp.servers.56a648')}</InlineStatus> : null}
        <Suspense fallback={<InlineStatus>{uiText('components.loading.9e0a40')}</InlineStatus>}>
          {isCreating || detail ? (
            <McpEditorPanel
              key={isCreating ? 'new' : selectedId}
              server={isCreating ? null : (detail ?? null)}
              isCreating={isCreating}
              onCreated={(id) => {
                setSelectedId(id);
                setIsCreating(false);
              }}
              onDeleted={() => {
                setSelectedId(null);
                setIsCreating(false);
              }}
            />
          ) : !detailQuery.isError ? (
            <InlineStatus>{uiText('components.loading.9e0a40')}</InlineStatus>
          ) : null}
        </Suspense>
      </ContentShell>
    );
  }

  return (
    <ContentShell
      breadcrumbs={['Console', 'MCP']}
      title="MCP"
      description={uiText('console.registered.servers.and.cataloged.tools.this.list.does.not.42a29e')}
      icon="Web"
      constrainWidth={false}
    >
      <div className={frame.page}>
        <section className={frame.kpiGrid3} aria-label="MCP">
          <div className={frame.kpiCard}>
            <div className={frame.kpiLabelRow}>
              <span className={frame.kpiLabel}>{uiText('console.mcp.kpi.servers')}</span>
            </div>
            <span className={frame.kpiValue}>{servers.length}</span>
          </div>
          <div className={frame.kpiCard}>
            <div className={frame.kpiLabelRow}>
              <span className={frame.kpiLabel}>{uiText('console.mcp.kpi.tools')}</span>
            </div>
            <span className={frame.kpiValue}>{totalTools}</span>
          </div>
          <div className={frame.kpiCard}>
            <div className={frame.kpiLabelRow}>
              <span className={frame.kpiLabel}>{uiText('console.mcp.kpi.projectOverrides')}</span>
            </div>
            <span className={frame.kpiValue}>{projectOverrideCount}</span>
          </div>
        </section>

        <ConsoleCatalogGrid
          items={gridItems}
          isLoading={mcpsQuery.isLoading}
          errorMessage={mcpsQuery.isError ? uiText('console.failed.to.load.mcp.servers.56a648') : null}
          emptyTitle={uiText('console.no.servers.6a715b')}
          emptyDescription={uiText('console.create.an.mcp.server.to.get.started.fd7139')}
          searchPlaceholder={uiText('console.search.mcps.a1bf51')}
          onItemClick={(id) => {
            setSelectedId(id);
            setIsCreating(false);
          }}
          ariaLabel={uiText('console.mcp.catalog.9ea029')}
          toolbar={
            <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={openCreate}>
              {uiText('console.new.mcp.server.66b601')}
            </Button>
          }
        />
      </div>
    </ContentShell>
  );
}
