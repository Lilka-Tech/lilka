import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { ConsoleBackButton, ConsoleCatalogGrid, type ConsoleCatalogGridItem } from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
import { trpc } from '@/client/lilka/service';
import { McpEditorPanel } from './McpEditorPanel';

type McpCategory = 'all' | 'workspace' | 'project' | 'registry' | 'disabled';

const MCP_CATEGORIES: ContextNavItem[] = [
  { id: 'all', label: 'Todos', icon: 'Web' },
  { id: 'workspace', label: 'Workspace', icon: 'Layers' },
  { id: 'project', label: 'Project', icon: 'FolderOpen' },
  { id: 'registry', label: 'Registry', icon: 'Web' },
  { id: 'disabled', label: 'Desativados', icon: 'X' },
];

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

function isMcpConnected(mcp: McpServer): boolean {
  return (mcp.tools?.length ?? 0) > 0;
}

function categoryTitle(category: McpCategory): string {
  switch (category) {
    case 'workspace':
      return 'Workspace';
    case 'project':
      return 'Project';
    case 'registry':
      return 'Registry';
    case 'disabled':
      return 'Desativados';
    default:
      return 'Todos';
  }
}

function toGridItem(mcp: McpServer): ConsoleCatalogGridItem {
  const connected = isMcpConnected(mcp);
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
        <Chip tone={connected ? 'ok' : 'default'}>{connected ? 'Conectado' : 'Offline'}</Chip>
        {mcp.isProjectShadow ? <Chip>Projeto</Chip> : null}
      </>
    ),
  };
}

export function McpLayout() {
  const [category, setCategory] = useState<McpCategory>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const mcpsQuery = trpc.mcpRouter.queryMcps.useQuery();
  const servers = (mcpsQuery.data ?? []) as unknown as McpServer[];

  const categoryCounts = useMemo(() => {
    const workspace = servers.filter((s) => !s.isProjectShadow).length;
    const project = servers.filter((s) => s.isProjectShadow).length;
    return {
      all: servers.length,
      workspace,
      project,
      registry: 0,
      disabled: 0,
    } as Record<McpCategory, number>;
  }, [servers]);

  const categoriesWithCounts = useMemo(() => MCP_CATEGORIES.map((c) => ({ ...c, count: categoryCounts[c.id as McpCategory] })), [categoryCounts]);

  const filteredServers = useMemo(() => {
    if (category === 'workspace') return servers.filter((s) => !s.isProjectShadow);
    if (category === 'project') return servers.filter((s) => s.isProjectShadow);
    return servers;
  }, [category, servers]);

  const gridItems = useMemo(() => filteredServers.map(toGridItem), [filteredServers]);
  const selected = useMemo(() => servers.find((s) => s.id === selectedId) ?? null, [servers, selectedId]);
  const title = categoryTitle(category);

  const openCreate = () => {
    setSelectedId(null);
    setIsCreating(true);
  };

  if (selected || isCreating) {
    return (
      <WorkspaceShell>
        <ContextNav items={categoriesWithCounts} activeId={category} onSelect={(id) => setCategory(id as McpCategory)} ariaLabel="Categorias MCP" />
        <ContentShell
          breadcrumbs={['Console', 'MCP', isCreating ? 'Novo servidor' : (selected?.name ?? '')]}
          title={isCreating ? 'Novo servidor MCP' : (selected?.name ?? '')}
          description={
            isCreating ? 'Configure nome, comando e argumentos do processo.' : `${selected?.transport ?? 'stdio'} · ${selected?.tools?.length ?? 0} tools`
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
      </WorkspaceShell>
    );
  }

  return (
    <WorkspaceShell>
      <ContextNav items={categoriesWithCounts} activeId={category} onSelect={(id) => setCategory(id as McpCategory)} ariaLabel="Categorias MCP" />
      <ContentShell breadcrumbs={['Console', 'MCP', title]} title={title} description="Gerencie servidores Model Context Protocol." icon="Web">
        <ConsoleCatalogGrid
          items={gridItems}
          isLoading={mcpsQuery.isLoading}
          errorMessage={mcpsQuery.isError ? 'Falha ao carregar servidores MCP.' : null}
          emptyTitle="Nenhum servidor"
          emptyDescription="Crie um servidor MCP para começar."
          searchPlaceholder="Buscar MCP..."
          onItemClick={(id) => {
            setSelectedId(id);
            setIsCreating(false);
          }}
          ariaLabel="Catálogo MCP"
          toolbar={
            <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={openCreate}>
              Novo servidor MCP
            </Button>
          }
        />
      </ContentShell>
    </WorkspaceShell>
  );
}
