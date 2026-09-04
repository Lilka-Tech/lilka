import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ConsoleBackButton, ConsoleCatalogGrid, type ConsoleCatalogGridItem } from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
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

function isMcpConnected(mcp: McpServer): boolean {
  return (mcp.tools?.length ?? 0) > 0;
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
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const mcpsQuery = trpc.mcpRouter.queryMcps.useQuery();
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
    );
  }

  return (
    <ContentShell breadcrumbs={['Console', 'MCP']} title="MCP" description="Gerencie servidores Model Context Protocol." icon="Web">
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
  );
}
