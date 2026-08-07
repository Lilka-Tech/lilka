import { useMemo, useState } from 'react';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { ResourceExplorer, ResourceListItem } from '@/client/lilka/components/shells/ResourceExplorer';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';
import { McpEditorPanel } from './McpEditorPanel';

type McpCategory = 'all' | 'workspace' | 'project' | 'registry' | 'disabled';

const MCP_CATEGORIES: ContextNavItem[] = [
  { id: 'all', label: 'Todos', icon: 'Web' },
  { id: 'workspace', label: 'Workspace', icon: 'Layers' },
  { id: 'project', label: 'Project', icon: 'FolderOpen' },
  { id: 'registry', label: 'Registry', icon: 'Globe' },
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

  return (
    <WorkspaceShell>
      <ContextNav items={categoriesWithCounts} activeId={category} onSelect={(id) => setCategory(id as McpCategory)} ariaLabel="Categorias MCP" />
      <McpExplorer
        servers={servers}
        category={category}
        selectedId={selectedId}
        isLoading={mcpsQuery.isLoading}
        isError={mcpsQuery.isError}
        onSelect={(id) => {
          setSelectedId(id);
          setIsCreating(false);
        }}
        onCreate={() => {
          setSelectedId(null);
          setIsCreating(true);
        }}
      />
      <McpContentArea
        servers={servers}
        selectedId={selectedId}
        isCreating={isCreating}
        onCreated={(id) => {
          setSelectedId(id);
          setIsCreating(false);
        }}
        onDeleted={() => {
          setSelectedId(null);
          setIsCreating(false);
        }}
        onCreate={() => {
          setSelectedId(null);
          setIsCreating(true);
        }}
      />
    </WorkspaceShell>
  );
}

// --- Explorer ---

interface McpExplorerProps {
  servers: McpServer[];
  category: McpCategory;
  selectedId: string | null;
  isLoading: boolean;
  isError: boolean;
  onSelect: (id: string) => void;
  onCreate: () => void;
}

function McpExplorer({ servers, category, selectedId, isLoading, isError, onSelect, onCreate }: McpExplorerProps) {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    let list = servers;
    if (category === 'workspace') list = servers.filter((s) => !s.isProjectShadow);
    else if (category === 'project') list = servers.filter((s) => s.isProjectShadow);

    if (!search.trim()) return list;
    const term = search.toLowerCase();
    return list.filter((s) => s.name.toLowerCase().includes(term) || (s.command ?? '').toLowerCase().includes(term));
  }, [servers, category, search]);

  return (
    <ResourceExplorer
      title="Servidores"
      icon="Web"
      count={filtered.length}
      search={search}
      onSearchChange={setSearch}
      searchPlaceholder="Buscar MCP..."
      onCreateClick={onCreate}
      createLabel="Novo servidor MCP"
    >
      {isLoading && (
        <div style={{ padding: 20, textAlign: 'center' }}>
          <InlineStatus icon="Refresh" compact>
            Carregando...
          </InlineStatus>
        </div>
      )}
      {isError && <EmptyState icon="X" title="Erro" description="Falha ao carregar servidores MCP." density="panel" tone="error" />}
      {!isLoading &&
        !isError &&
        filtered.map((mcp) => {
          const connected = isMcpConnected(mcp);
          const toolCount = mcp.tools?.length ?? 0;
          return (
            <ResourceListItem
              key={mcp.id}
              id={mcp.id}
              name={mcp.name}
              description={`${mcp.transport} · ${toolCount} tools`}
              isActive={mcp.id === selectedId}
              onSelect={onSelect}
              badges={[connected ? 'Conectado' : 'Offline', mcp.isProjectShadow ? 'Projeto' : ''].filter(Boolean)}
            />
          );
        })}
      {!isLoading && !isError && filtered.length === 0 && (
        <EmptyState
          icon="Web"
          title={search ? 'Nenhum resultado' : 'Nenhum servidor'}
          description={search ? 'Ajuste a busca.' : 'Crie um servidor MCP para começar.'}
          density="panel"
        />
      )}
    </ResourceExplorer>
  );
}

// --- Content Area ---

interface McpContentAreaProps {
  servers: McpServer[];
  selectedId: string | null;
  isCreating: boolean;
  onCreated: (id: string) => void;
  onDeleted: () => void;
  onCreate: () => void;
}

function McpContentArea({ servers, selectedId, isCreating, onCreated, onDeleted, onCreate }: McpContentAreaProps) {
  const selected = useMemo(() => servers.find((s) => s.id === selectedId) ?? null, [servers, selectedId]);

  if (!selected && !isCreating) {
    return (
      <ContentShell breadcrumbs={['Console', 'MCP']} title="MCP Servers" description="Gerencie servidores Model Context Protocol." icon="Web">
        <EmptyState
          icon="Web"
          title="Nenhum servidor selecionado"
          description="Selecione um servidor na lista ou crie um novo para configurar ferramentas MCP."
          density="fill"
          actions={[{ label: 'Novo servidor MCP', variant: 'primary', onClick: onCreate }]}
        />
      </ContentShell>
    );
  }

  return (
    <ContentShell
      breadcrumbs={['Console', 'MCP', isCreating ? 'Novo servidor' : (selected?.name ?? '')]}
      title={isCreating ? 'Novo servidor MCP' : (selected?.name ?? '')}
      description={
        isCreating ? 'Configure nome, comando e argumentos do processo.' : `${selected?.transport ?? 'stdio'} · ${selected?.tools?.length ?? 0} tools`
      }
      icon="Web"
    >
      <McpEditorPanel server={selected} isCreating={isCreating} onCreated={onCreated} onDeleted={onDeleted} />
    </ContentShell>
  );
}
