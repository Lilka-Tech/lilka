import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ConsoleBackButton, ConsoleCatalogGrid, type ConsoleCatalogGridItem } from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { McpEditorPanel } from './McpEditorPanel';

type McpServer = {
  id: string;
  name: string;
  transport: 'stdio' | 'streamable-http' | 'sse';
  command?: string | null;
  args?: string[] | null;
  url?: string | null;
  envData?: Record<string, string> | null;
  tools?: Array<{ id: string; name: string; description: string }>;
  isProjectShadow?: boolean;
  originCapabilityId?: string | null;
  originProjectId?: string | null;
};

function toGridItem(mcp: McpServer): ConsoleCatalogGridItem {
  const toolCount = mcp.tools?.length ?? 0;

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
  const mcpsQuery = trpc.mcpRouter.queryMcps.useQuery(undefined);
  // Live updates replace the previous 5s polling: the backend emits the full list
  // (with connectionStatus + tools) on any change, and we push it into the query cache.
  // The subscription output type cannot be statically inferred from a generator procedure,
  // so onData is received untyped; we cast to the query's own data type at setData. Unlike
  // `as never`, this cast is shape-checked against queryMcps, so a divergence in the query
  // schema surfaces as a compile error here.
  type McpList = NonNullable<(typeof mcpsQuery)['data']>;
  trpc.mcpRouter.subscribeMcps.useSubscription(undefined, {
    onData: (list) => {
      utils.mcpRouter.queryMcps.setData(undefined, list as unknown as McpList);
    },
  });
  const servers = (mcpsQuery.data ?? []) as unknown as McpServer[];

  const gridItems = useMemo(() => servers.map(toGridItem), [servers]);
  const selected = useMemo(() => servers.find((s) => s.id === selectedId) ?? null, [servers, selectedId]);

  const openCreate = () => {
    setSelectedId(null);
    setIsCreating(true);
  };

  if (selected || isCreating) {
    return (
      <ContentShell
        breadcrumbs={['Console', 'MCP', isCreating ? uiText('console.new.server.6f83eb') : (selected?.name ?? '')]}
        title={isCreating ? uiText('console.new.mcp.server.66b601') : (selected?.name ?? '')}
        description={
          isCreating
            ? uiText('console.configure.the.process.name.command.and.arguments.6034e3')
            : `${selected?.transport ?? 'stdio'} · ${selected?.tools?.length ?? 0} tools`
        }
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
        <McpEditorPanel
          server={selected}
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
      </ContentShell>
    );
  }

  return (
    <ContentShell
      breadcrumbs={['Console', 'MCP']}
      title="MCP"
      description={uiText('console.registered.servers.and.cataloged.tools.this.list.does.not.42a29e')}
      icon="Web"
    >
      <section aria-label="MCP Action Surface" className="lk-agent-runtime__notice">
        <h3>MCP provider · Action Surface</h3>
        <p>
          Search servers and capabilities first. The MCP provider materializes bounded executable actions; remote schemas determine choice or choice + generate
          fields. Configure provider availability, surface limits and the optional System 1 generator in each Agent’s Runtime settings.
        </p>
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
    </ContentShell>
  );
}
