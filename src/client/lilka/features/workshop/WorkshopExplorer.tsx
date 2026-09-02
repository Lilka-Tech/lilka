import type { CSSProperties } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { NewAgentDialog } from '@/client/lilka/features/console/views/AgentsView/NewAgentDialog';
import { useActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import harnessStyles from '@/client/lilka/features/projects/harness/HarnessEditorial.module.css';
import { trpc } from '@/client/lilka/service';
import { WORKSHOP_RESOURCE_TYPES, type WorkshopResourceType } from './workshop.types';

const explorerStyle: CSSProperties = {
  width: 280,
  minWidth: 240,
  maxWidth: 320,
  display: 'flex',
  flexDirection: 'column',
  borderRight: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  overflow: 'hidden',
  flexShrink: 0,
};

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '12px 14px 8px',
  gap: 8,
  flexShrink: 0,
};

const headerTitleStyle: CSSProperties = {
  fontSize: 12,
  fontWeight: 700,
  color: 'var(--lk-fg-2)',
  display: 'flex',
  alignItems: 'center',
  gap: 6,
};

const countBadgeStyle: CSSProperties = {
  fontSize: 10,
  fontWeight: 600,
  color: 'var(--lk-fg-3)',
  background: 'var(--lk-bg-2)',
  borderRadius: 4,
  padding: '1px 5px',
};

const searchWrapStyle: CSSProperties = {
  padding: '0 14px 10px',
  flexShrink: 0,
};

const searchInputStyle: CSSProperties = {
  width: '100%',
  height: 30,
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  padding: '0 10px 0 30px',
  fontSize: 12,
  boxSizing: 'border-box',
};

const searchIconStyle: CSSProperties = {
  position: 'absolute',
  left: 8,
  top: '50%',
  transform: 'translateY(-50%)',
  pointerEvents: 'none',
  color: 'var(--lk-fg-3)',
};

const listStyle: CSSProperties = {
  flex: 1,
  overflowY: 'auto',
  overflowX: 'hidden',
  padding: '0 8px 12px',
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
};

const itemStyle: CSSProperties = {
  width: '100%',
  border: '1px solid transparent',
  borderRadius: 8,
  padding: '10px 12px',
  display: 'flex',
  flexDirection: 'column',
  gap: 3,
  cursor: 'pointer',
  textAlign: 'left',
  fontFamily: 'var(--lk-ff)',
  color: 'var(--lk-fg)',
  background: 'transparent',
  transition: 'background 0.1s, border-color 0.1s',
};

const itemNameStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 600,
  lineHeight: 1.35,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const itemMetaStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  lineHeight: 1.3,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const itemBadgeRowStyle: CSSProperties = {
  display: 'flex',
  gap: 4,
  marginTop: 2,
  flexWrap: 'wrap',
};

const badgeStyle: CSSProperties = {
  fontSize: 10,
  fontWeight: 600,
  padding: '1px 6px',
  borderRadius: 4,
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
  color: 'var(--lk-fg-3)',
};

const contextMenuStyle: CSSProperties = {
  position: 'fixed',
  zIndex: 9999,
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  boxShadow: 'var(--lk-sh-2)',
  padding: '4px',
  minWidth: 140,
};

const contextMenuItemStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  width: '100%',
  padding: '8px 12px',
  border: 'none',
  borderRadius: 6,
  background: 'transparent',
  color: 'var(--lk-error)',
  fontSize: 12,
  fontWeight: 500,
  cursor: 'pointer',
  fontFamily: 'var(--lk-ff)',
  textAlign: 'left',
};

const contextMenuItemDisabledStyle: CSSProperties = {
  ...contextMenuItemStyle,
  color: 'var(--lk-fg-3)',
  cursor: 'not-allowed',
  opacity: 0.5,
};

const dialogOverlayStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 10000,
  background: 'rgba(0, 0, 0, 0.4)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
};

const dialogStyle: CSSProperties = {
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 12,
  boxShadow: 'var(--lk-sh-2)',
  padding: '24px',
  maxWidth: 380,
  width: '90%',
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
};

const dialogTitleStyle: CSSProperties = {
  fontSize: 14,
  fontWeight: 600,
  color: 'var(--lk-fg)',
  lineHeight: 1.4,
};

const dialogDescStyle: CSSProperties = {
  fontSize: 12,
  color: 'var(--lk-fg-3)',
  lineHeight: 1.4,
};

const dialogActionsStyle: CSSProperties = {
  display: 'flex',
  justifyContent: 'flex-end',
  gap: 8,
  marginTop: 4,
};

const dialogBtnBaseStyle: CSSProperties = {
  padding: '8px 16px',
  borderRadius: 6,
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
  border: 'none',
  fontFamily: 'var(--lk-ff)',
};

const dialogCancelBtnStyle: CSSProperties = {
  ...dialogBtnBaseStyle,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  border: '1px solid var(--lk-border)',
};

const dialogDeleteBtnStyle: CSSProperties = {
  ...dialogBtnBaseStyle,
  background: 'var(--lk-error)',
  color: '#fff',
};

type ContextMenuState = {
  x: number;
  y: number;
  id: string;
  name: string;
  type: WorkshopResourceType;
  isProtected: boolean;
} | null;
type DeleteConfirmState = {
  id: string;
  name: string;
  type: WorkshopResourceType;
} | null;

const PROTECTED_AGENT_NAMES = ['Assistente Geral', 'Orch', 'Memory Manager'];

interface WorkshopExplorerProps {
  resourceType: WorkshopResourceType;
  projectId: string;
  activeResourceId: string | null;
  onSelectResource: (id: string) => void;
  onResourceTypeChange?: (type: WorkshopResourceType) => void;
  toast: {
    showSuccess: (msg: string) => void;
    showInfo: (msg: string) => void;
  };
  onCollapse?: () => void;
}

export function WorkshopExplorer({
  resourceType,
  projectId,
  activeResourceId,
  onSelectResource,
  onResourceTypeChange,
  toast,
  onCollapse,
}: WorkshopExplorerProps) {
  const [search, setSearch] = useState('');
  const [filteredCount, setFilteredCount] = useState<number | null>(null);
  const [showNewAgentDialog, setShowNewAgentDialog] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<DeleteConfirmState>(null);
  const utils = trpc.useUtils();

  const createAgency = trpc.agencyRouter.createAgency.useMutation({
    onSuccess: (agency) => {
      void utils.agencyRouter.queryAgencies.invalidate();
      onSelectResource(agency.id);
      toast.showSuccess('Agência criada. Complete o fluxo.');
    },
  });
  const createCommand = trpc.commandRouter.createCommand.useMutation({
    onSuccess: (command) => {
      void utils.commandRouter.queryCommands.invalidate({ projectId });
      onSelectResource((command as { id: string }).id);
      toast.showSuccess('Comando criado. Complete a configuração.');
    },
  });
  const saveTool = trpc.customToolRouter.saveTool.useMutation({
    onSuccess: (tool) => {
      void utils.customToolRouter.list.invalidate({ projectId });
      onSelectResource((tool as { ref: string }).ref);
      toast.showSuccess('Tool criada. Configure e teste antes de concedê-la a um agente.');
    },
  });
  const saveToolPack = trpc.customToolRouter.savePack.useMutation({
    onSuccess: (pack) => {
      void utils.customToolRouter.list.invalidate({ projectId });
      onSelectResource(`pack:${(pack as { ref: string }).ref}`);
      toast.showSuccess('Tool pack criado com uma tool inicial.');
    },
  });

  const deleteAgent = trpc.agentRouter.deleteAgent.useMutation({
    onSuccess: (_data, variables) => {
      void utils.agentRouter.queryAgents.invalidate();
      if (activeResourceId === variables.id) onSelectResource('');
      toast.showInfo('Agente deletado.');
    },
  });
  const deleteAgency = trpc.agencyRouter.deleteAgency.useMutation({
    onSuccess: (_data, variables) => {
      void utils.agencyRouter.queryAgencies.invalidate();
      void utils.agencyRouter.queryAgenciesByIds.invalidate();
      void utils.agencyRouter.queryAgenciesByProject.invalidate({ projectId });
      void utils.projectRouter.queryProjectById.invalidate({ id: projectId });
      if (activeResourceId === variables.id) onSelectResource('');
      toast.showInfo('Agência deletada.');
    },
  });
  const deleteCommand = trpc.commandRouter.deleteCommand.useMutation({
    onSuccess: (_data, variables) => {
      void utils.commandRouter.queryCommands.invalidate({ projectId });
      if (activeResourceId === variables.id) onSelectResource('');
      toast.showInfo('Comando deletado.');
    },
  });
  const deleteTool = trpc.customToolRouter.remove.useMutation({
    onSuccess: () => {
      void utils.customToolRouter.list.invalidate({ projectId });
      onSelectResource('');
      toast.showInfo('Tool removida.');
    },
  });
  const deleteToolPack = trpc.customToolRouter.removePack.useMutation({
    onSuccess: () => {
      void utils.customToolRouter.list.invalidate({ projectId });
      onSelectResource('');
      toast.showInfo('Tool pack removido.');
    },
  });

  const handleContextMenu = useCallback(
    (e: React.MouseEvent, id: string, name: string, isProtected: boolean) => {
      e.preventDefault();
      e.stopPropagation();
      setContextMenu({
        x: e.clientX,
        y: e.clientY,
        id,
        name,
        type: resourceType,
        isProtected,
      });
    },
    [resourceType],
  );

  const handleCloseContextMenu = useCallback(() => {
    setContextMenu(null);
  }, []);

  const handleRequestDelete = useCallback(() => {
    if (!contextMenu) return;
    setDeleteConfirm({
      id: contextMenu.id,
      name: contextMenu.name,
      type: contextMenu.type,
    });
    setContextMenu(null);
  }, [contextMenu]);

  const handleConfirmDelete = useCallback(() => {
    if (!deleteConfirm) return;
    const { id, type } = deleteConfirm;
    if (type === 'agents') deleteAgent.mutate({ id });
    else if (type === 'agencies') deleteAgency.mutate({ id });
    else if (type === 'commands') deleteCommand.mutate({ projectId, id });
    else if (type === 'tools' && id.startsWith('pack:')) deleteToolPack.mutate({ projectId, packRef: id.slice(5), force: false });
    else if (type === 'tools') deleteTool.mutate({ projectId, toolRef: id, force: false });
    setDeleteConfirm(null);
  }, [deleteConfirm, deleteAgent, deleteAgency, deleteCommand, deleteTool, deleteToolPack, projectId]);

  const handleCancelDelete = useCallback(() => {
    setDeleteConfirm(null);
  }, []);

  const handleCreate = () => {
    if (resourceType === 'agents') {
      setShowNewAgentDialog(true);
      return;
    }
    if (resourceType === 'agencies') {
      createAgency.mutate({
        name: 'Nova agência',
        description: 'Descreva o objetivo deste workflow.',
        projectId,
      });
      return;
    }
    if (resourceType === 'commands') {
      createCommand.mutate({
        name: 'Novo comando',
        description: 'Descreva o que este comando executa.',
        projectId,
      });
      return;
    }
    const suffix = crypto.randomUUID().slice(0, 8);
    saveTool.mutate({
      projectId,
      approve: false,
      artifact: {
        schemaVersion: 1,
        type: 'tool',
        ref: `local.tool.${suffix}`,
        name: 'Nova tool HTTP',
        runtimeName: `custom_tool_${suffix}`,
        description: 'Descreva o que esta tool executa.',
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
    const suffix = crypto.randomUUID().slice(0, 8);
    const tool = {
      schemaVersion: 1 as const,
      type: 'tool' as const,
      ref: `local.pack.${suffix}.tool`,
      name: 'Tool inicial',
      runtimeName: `pack_tool_${suffix}`,
      description: 'Configure a primeira tool deste pack.',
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
        name: 'Novo tool pack',
        description: 'Descreva o objetivo deste pack.',
        version: '0.1.0',
        tools: [tool],
        permissions: tool.permissions,
        compatibility: tool.compatibility,
        publisher: null,
      },
    });
  };

  const typeConfig = WORKSHOP_RESOURCE_TYPES.find((t) => t.id === resourceType) ?? WORKSHOP_RESOURCE_TYPES[0];

  return (
    <aside
      style={{
        ...explorerStyle,
        display: undefined,
        width: undefined,
        minWidth: undefined,
        maxWidth: undefined,
        background: undefined,
      }}
      className={harnessStyles.workshopExplorer}
      aria-label={`Explorer de ${typeConfig.label}`}
      data-workshop-explorer
    >
      <div style={{ ...headerStyle, padding: undefined }} className={harnessStyles.workshopHeader}>
        <span style={headerTitleStyle}>
          <Icon name={typeConfig.icon as IconName} size="sm" />
          {typeConfig.label}
          {filteredCount !== null && <span style={countBadgeStyle}>{filteredCount}</span>}
        </span>
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          onClick={handleCreate}
          aria-label={`Criar ${typeConfig.labelSingular}`}
          disabled={createAgency.isPending || createCommand.isPending}
          style={{ height: 26, width: 26 }}
        >
          <Icon name="Plus" size="sm" />
        </Button>
        {resourceType === 'tools' ? (
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={handleCreatePack}
            aria-label="Criar tool pack"
            disabled={saveToolPack.isPending}
            style={{ height: 26, width: 26 }}
          >
            <Icon name="Tool" size="sm" />
          </Button>
        ) : null}
        {onCollapse ? (
          <Button variant="ghost" size="sm" iconOnly onClick={onCollapse} aria-label="Recolher lista de recursos" style={{ height: 26, width: 26 }}>
            <Icon name="PanelLeftClose" size="sm" />
          </Button>
        ) : null}
      </div>

      {onResourceTypeChange ? (
        <nav className={harnessStyles.workshopTypes} aria-label="Tipos de recurso do Workshop">
          {WORKSHOP_RESOURCE_TYPES.map((type) => {
            const active = type.id === resourceType;
            return (
              <button
                key={type.id}
                type="button"
                className={`${harnessStyles.workshopType} ${active ? harnessStyles.workshopTypeActive : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => onResourceTypeChange(type.id)}
                title={type.label}
              >
                <Icon name={type.icon as IconName} size="sm" />
                <span>{type.label}</span>
              </button>
            );
          })}
        </nav>
      ) : null}

      <div style={searchWrapStyle}>
        <div style={{ position: 'relative' }}>
          <span style={searchIconStyle}>
            <Icon name="Search" size="sm" />
          </span>
          <input
            type="text"
            placeholder={`Buscar ${typeConfig.label.toLowerCase()}...`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{
              ...searchInputStyle,
              height: undefined,
              background: undefined,
            }}
            className={harnessStyles.workshopSearch}
            aria-label={`Buscar ${typeConfig.label.toLowerCase()}`}
          />
        </div>
      </div>

      <ExplorerList
        resourceType={resourceType}
        projectId={projectId}
        activeResourceId={activeResourceId}
        onSelectResource={onSelectResource}
        search={search}
        onCountChange={setFilteredCount}
        onContextMenu={handleContextMenu}
      />

      {showNewAgentDialog && (
        <NewAgentDialog
          scopeProjectId={projectId}
          onCreated={(agentId) => {
            onSelectResource(agentId);
            setShowNewAgentDialog(false);
          }}
          onClose={() => setShowNewAgentDialog(false)}
        />
      )}

      {contextMenu && (
        <ExplorerContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          isProtected={contextMenu.isProtected}
          onDelete={handleRequestDelete}
          onClose={handleCloseContextMenu}
        />
      )}

      {deleteConfirm && <DeleteConfirmDialog name={deleteConfirm.name} onConfirm={handleConfirmDelete} onCancel={handleCancelDelete} />}
    </aside>
  );
}

interface ExplorerListProps {
  resourceType: WorkshopResourceType;
  projectId: string;
  activeResourceId: string | null;
  onSelectResource: (id: string) => void;
  search: string;
  onCountChange: (count: number | null) => void;
  onContextMenu: (e: React.MouseEvent, id: string, name: string, isProtected: boolean) => void;
}

function ExplorerList({ resourceType, projectId, activeResourceId, onSelectResource, search, onCountChange, onContextMenu }: ExplorerListProps) {
  switch (resourceType) {
    case 'agents':
      return (
        <AgentExplorerList
          projectId={projectId}
          activeResourceId={activeResourceId}
          onSelectResource={onSelectResource}
          search={search}
          onCountChange={onCountChange}
          onContextMenu={onContextMenu}
        />
      );
    case 'agencies':
      return (
        <AgencyExplorerList
          projectId={projectId}
          activeResourceId={activeResourceId}
          onSelectResource={onSelectResource}
          search={search}
          onCountChange={onCountChange}
          onContextMenu={onContextMenu}
        />
      );
    case 'commands':
      return (
        <CommandExplorerList
          projectId={projectId}
          activeResourceId={activeResourceId}
          onSelectResource={onSelectResource}
          search={search}
          onCountChange={onCountChange}
          onContextMenu={onContextMenu}
        />
      );
    case 'tools':
      return (
        <ToolExplorerList
          projectId={projectId}
          activeResourceId={activeResourceId}
          onSelectResource={onSelectResource}
          search={search}
          onCountChange={onCountChange}
          onContextMenu={onContextMenu}
        />
      );
  }
}

function ToolExplorerList({
  projectId,
  activeResourceId,
  onSelectResource,
  search,
  onCountChange,
  onContextMenu,
}: {
  projectId: string;
  activeResourceId: string | null;
  onSelectResource: (id: string) => void;
  search: string;
  onCountChange: (count: number | null) => void;
  onContextMenu: (e: React.MouseEvent, id: string, name: string, isProtected: boolean) => void;
}) {
  const query = trpc.customToolRouter.list.useQuery({ projectId });
  const tools = useMemo(
    () =>
      (query.data?.tools ?? []).filter((tool) => Boolean(tool.ref) && `${tool.name} ${tool.description ?? ''}`.toLowerCase().includes(search.toLowerCase())),
    [query.data, search],
  );
  const packs = useMemo(
    () => (query.data?.packs ?? []).filter((pack) => `${pack.name} ${pack.description ?? ''}`.toLowerCase().includes(search.toLowerCase())),
    [query.data, search],
  );
  useEffect(() => {
    if (!query.isLoading) onCountChange(tools.length + packs.length);
  }, [packs.length, query.isLoading, onCountChange, tools.length]);
  if (query.isLoading)
    return (
      <InlineStatus icon="Refresh" compact>
        Carregando...
      </InlineStatus>
    );
  if (!tools.length && !packs.length) return <EmptyState icon="Tool" title="Nenhuma tool" description="Crie a primeira tool deste projeto." density="panel" />;
  return (
    <div style={{ ...listStyle, padding: undefined }} className={harnessStyles.workshopList} role="listbox" aria-label="Lista de tools">
      {packs.map((pack) => (
        <ResourceListItem
          key={`pack:${pack.ref}`}
          id={`pack:${pack.ref}`}
          name={pack.name}
          description={pack.description}
          isActive={activeResourceId === `pack:${pack.ref}`}
          onSelect={onSelectResource}
          badges={['pack', pack.version, pack.status]}
          onContextMenu={(event) => onContextMenu(event, `pack:${pack.ref}`, pack.name, false)}
        />
      ))}
      {tools.map((tool) => {
        const ref = tool.ref ?? '';
        return (
          <ResourceListItem
            key={ref}
            id={ref}
            name={tool.displayName ?? tool.name}
            description={tool.description}
            isActive={activeResourceId === tool.ref}
            onSelect={onSelectResource}
            badges={[String((tool.executor as { type?: string } | null)?.type ?? 'unresolved'), tool.version ?? 'draft', tool.status]}
            onContextMenu={(event) => onContextMenu(event, ref, tool.displayName ?? tool.name, false)}
          />
        );
      })}
    </div>
  );
}

function AgentExplorerList({
  projectId,
  activeResourceId,
  onSelectResource,
  search,
  onCountChange,
  onContextMenu,
}: {
  projectId: string;
  activeResourceId: string | null;
  onSelectResource: (id: string) => void;
  search: string;
  onCountChange: (count: number | null) => void;
  onContextMenu: (e: React.MouseEvent, id: string, name: string, isProtected: boolean) => void;
}) {
  const agentsQuery = trpc.agentRouter.queryAgentsByProject.useQuery({ projectId }, { staleTime: 30_000 });
  const agents = useMemo(() => {
    const all = agentsQuery.data ?? [];
    if (!search.trim()) return all;
    const term = search.toLowerCase();
    return all.filter((a) => a.name.toLowerCase().includes(term) || (a.description ?? '').toLowerCase().includes(term));
  }, [agentsQuery.data, search]);

  useEffect(() => {
    if (!agentsQuery.isLoading) {
      onCountChange(agents.length);
    }
  }, [agents.length, agentsQuery.isLoading, onCountChange]);

  if (agentsQuery.isLoading) {
    return (
      <div style={{ padding: 20, textAlign: 'center' }}>
        <InlineStatus icon="Refresh" compact>
          Carregando...
        </InlineStatus>
      </div>
    );
  }

  if (agentsQuery.isError) {
    return (
      <div style={{ padding: 12 }}>
        <EmptyState icon="X" title="Erro" description="Falha ao carregar agentes." density="panel" tone="error" />
      </div>
    );
  }

  if (agents.length === 0) {
    return (
      <div style={{ padding: 12 }}>
        <EmptyState
          icon="Agents"
          title={search ? 'Nenhum resultado' : 'Nenhum agente'}
          description={search ? 'Ajuste a busca.' : 'Crie um agente para começar.'}
          density="panel"
        />
      </div>
    );
  }

  return (
    <div style={{ ...listStyle, padding: undefined }} className={harnessStyles.workshopList} role="listbox" aria-label="Lista de agentes">
      {agents.map((agent) => {
        const isProtected = agent.type === 'system' || PROTECTED_AGENT_NAMES.includes(agent.name);
        return (
          <ResourceListItem
            key={agent.id}
            id={agent.id}
            name={agent.name}
            description={agent.description}
            isActive={agent.id === activeResourceId}
            onSelect={onSelectResource}
            badges={[agent.type === 'system' ? 'Sistema' : null, agent.acpProvider ? 'ACP' : null].filter(Boolean) as string[]}
            emoji={agent.emoji}
            onContextMenu={(e) => onContextMenu(e, agent.id, agent.name, isProtected)}
          />
        );
      })}
    </div>
  );
}

function AgencyExplorerList({
  projectId,
  activeResourceId,
  onSelectResource,
  search,
  onCountChange,
  onContextMenu,
}: {
  projectId: string;
  activeResourceId: string | null;
  onSelectResource: (id: string) => void;
  search: string;
  onCountChange: (count: number | null) => void;
  onContextMenu: (e: React.MouseEvent, id: string, name: string, isProtected: boolean) => void;
}) {
  const { scope } = useActiveProject();
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, {
    staleTime: 30_000,
  });
  const linkedAgencyIds = useMemo(() => new Set(scope?.linkedAgencies.map((agency) => agency.id) ?? []), [scope?.linkedAgencies]);
  const agencies = useMemo(() => {
    // Marketplace agencies can be shared across projects. The Workshop is a
    // project surface, so it must honor both project-owned agencies and the
    // agency IDs explicitly linked to this project.
    const all = (agenciesQuery.data ?? []).filter((agency) => agency.projectId === projectId || linkedAgencyIds.has(agency.id));
    if (!search.trim()) return all;
    const term = search.toLowerCase();
    return all.filter((a) => a.name.toLowerCase().includes(term) || (a.description ?? '').toLowerCase().includes(term));
  }, [agenciesQuery.data, linkedAgencyIds, projectId, search]);

  useEffect(() => {
    if (!agenciesQuery.isLoading) {
      onCountChange(agencies.length);
    }
  }, [agencies.length, agenciesQuery.isLoading, onCountChange]);

  if (agenciesQuery.isLoading) {
    return (
      <div style={{ padding: 20, textAlign: 'center' }}>
        <InlineStatus icon="Refresh" compact>
          Carregando...
        </InlineStatus>
      </div>
    );
  }

  if (agenciesQuery.isError) {
    return (
      <div style={{ padding: 12 }}>
        <EmptyState icon="X" title="Erro" description="Falha ao carregar agências." density="panel" tone="error" />
      </div>
    );
  }

  if (agencies.length === 0) {
    return (
      <div style={{ padding: 12 }}>
        <EmptyState
          icon="Agency"
          title={search ? 'Nenhum resultado' : 'Nenhuma agência'}
          description={search ? 'Ajuste a busca.' : 'Crie uma agência para começar.'}
          density="panel"
        />
      </div>
    );
  }

  return (
    <div style={{ ...listStyle, padding: undefined }} className={harnessStyles.workshopList} role="listbox" aria-label="Lista de agências">
      {agencies.map((agency) => (
        <ResourceListItem
          key={agency.id}
          id={agency.id}
          name={agency.name}
          description={agency.description}
          isActive={agency.id === activeResourceId}
          onSelect={onSelectResource}
          badges={[]}
          onContextMenu={(e) => onContextMenu(e, agency.id, agency.name, false)}
        />
      ))}
    </div>
  );
}

function CommandExplorerList({
  projectId,
  activeResourceId,
  onSelectResource,
  search,
  onCountChange,
  onContextMenu,
}: {
  projectId: string;
  activeResourceId: string | null;
  onSelectResource: (id: string) => void;
  search: string;
  onCountChange: (count: number | null) => void;
  onContextMenu: (e: React.MouseEvent, id: string, name: string, isProtected: boolean) => void;
}) {
  const commandsQuery = trpc.commandRouter.queryCommands.useQuery({ projectId }, { staleTime: 10_000 });
  const commands = useMemo(() => {
    const raw = commandsQuery.data ?? [];
    const all = raw as unknown as {
      id: string;
      name: string;
      description?: string | null;
    }[];
    if (!search.trim()) return all;
    const term = search.toLowerCase();
    return all.filter((c) => c.name.toLowerCase().includes(term) || (c.description ?? '').toLowerCase().includes(term));
  }, [commandsQuery.data, search]);

  useEffect(() => {
    if (!commandsQuery.isLoading) {
      onCountChange(commands.length);
    }
  }, [commands.length, commandsQuery.isLoading, onCountChange]);

  if (commandsQuery.isLoading) {
    return (
      <div style={{ padding: 20, textAlign: 'center' }}>
        <InlineStatus icon="Refresh" compact>
          Carregando...
        </InlineStatus>
      </div>
    );
  }

  if (commandsQuery.isError) {
    return (
      <div style={{ padding: 12 }}>
        <EmptyState icon="X" title="Erro" description="Falha ao carregar comandos." density="panel" tone="error" />
      </div>
    );
  }

  if (commands.length === 0) {
    return (
      <div style={{ padding: 12 }}>
        <EmptyState
          icon="Terminal"
          title={search ? 'Nenhum resultado' : 'Nenhum comando'}
          description={search ? 'Ajuste a busca.' : 'Crie um comando para começar.'}
          density="panel"
        />
      </div>
    );
  }

  return (
    <div style={{ ...listStyle, padding: undefined }} className={harnessStyles.workshopList} role="listbox" aria-label="Lista de comandos">
      {commands.map((cmd) => (
        <ResourceListItem
          key={cmd.id}
          id={cmd.id}
          name={cmd.name}
          description={cmd.description}
          isActive={cmd.id === activeResourceId}
          onSelect={onSelectResource}
          badges={[]}
          onContextMenu={(e) => onContextMenu(e, cmd.id, cmd.name, false)}
        />
      ))}
    </div>
  );
}

interface ResourceListItemProps {
  id: string;
  name: string;
  description?: string | null;
  isActive: boolean;
  onSelect: (id: string) => void;
  badges: string[];
  emoji?: string | null;
  onContextMenu?: (e: React.MouseEvent) => void;
}

function ResourceListItem({ id, name, description, isActive, onSelect, badges, emoji, onContextMenu }: ResourceListItemProps) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={isActive}
      onClick={() => onSelect(id)}
      onContextMenu={onContextMenu}
      style={{
        ...itemStyle,
        padding: undefined,
        border: undefined,
        background: undefined,
        boxShadow: undefined,
      }}
      className={`${harnessStyles.workshopItem} ${isActive ? harnessStyles.workshopItemActive : ''}`}
    >
      <span style={itemNameStyle}>
        {emoji ? `${emoji} ` : ''}
        {name || 'Sem nome'}
      </span>
      {description && <span style={itemMetaStyle}>{description}</span>}
      {badges.length > 0 && (
        <span style={itemBadgeRowStyle}>
          {badges.map((badge) => (
            <span key={badge} style={badgeStyle}>
              {badge}
            </span>
          ))}
        </span>
      )}
    </button>
  );
}

function ExplorerContextMenu({
  x,
  y,
  isProtected,
  onDelete,
  onClose,
}: {
  x: number;
  y: number;
  isProtected: boolean;
  onDelete: () => void;
  onClose: () => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [onClose]);

  return (
    <div ref={menuRef} style={{ ...contextMenuStyle, left: x, top: y }}>
      <button
        type="button"
        style={isProtected ? contextMenuItemDisabledStyle : contextMenuItemStyle}
        disabled={isProtected}
        onClick={isProtected ? undefined : onDelete}
        onMouseOver={(e) => {
          if (!isProtected) e.currentTarget.style.background = 'var(--lk-bg-2)';
        }}
        onFocus={(e) => {
          if (!isProtected) e.currentTarget.style.background = 'var(--lk-bg-2)';
        }}
        onMouseOut={(e) => {
          e.currentTarget.style.background = 'transparent';
        }}
        onBlur={(e) => {
          e.currentTarget.style.background = 'transparent';
        }}
      >
        <Icon name="Trash" size="sm" />
        Deletar
      </button>
    </div>
  );
}

function DeleteConfirmDialog({ name, onConfirm, onCancel }: { name: string; onConfirm: () => void; onCancel: () => void }) {
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [onCancel]);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: dialog overlay dismiss pattern
    <div
      role="presentation"
      style={dialogOverlayStyle}
      onClick={onCancel}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') onCancel();
      }}
    >
      <div role="dialog" style={dialogStyle} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        <span style={dialogTitleStyle}>Tem certeza que deseja deletar &apos;{name}&apos;?</span>
        <span style={dialogDescStyle}>Esta ação não pode ser desfeita.</span>
        <div style={dialogActionsStyle}>
          <button type="button" style={dialogCancelBtnStyle} onClick={onCancel}>
            Cancelar
          </button>
          <button type="button" style={dialogDeleteBtnStyle} onClick={onConfirm}>
            Deletar
          </button>
        </div>
      </div>
    </div>
  );
}
