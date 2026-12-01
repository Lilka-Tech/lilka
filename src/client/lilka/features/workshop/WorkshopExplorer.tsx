import type { CSSProperties } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { EditorialBadge } from '@/client/lilka/components/ui/EditorialSurface';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { NewAgentDialog } from '@/client/lilka/features/console/views/AgentsView/NewAgentDialog';
import harnessStyles from '@/client/lilka/features/projects/harness/HarnessEditorial.module.css';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { describeAgentCopy } from '@/client/lilka/utils/agentPresentation';
import { isNativeAgentIdentity } from '@/server/shared/types/native-agent-identity';
import { encodeDotAgentsPackId, encodeDotAgentsToolId, parseDotAgentsPackId, parseDotAgentsToolId } from './editors/tools/dotagentsToolId';
import { WorkshopImportDialog } from './WorkshopImportDialog';
import { WORKSHOP_RESOURCE_TYPES, type WorkshopResourceType } from './workshop.types';

const searchWrapStyle: CSSProperties = {
  padding: '0 14px 10px',
  flexShrink: 0,
};

const searchIconStyle: CSSProperties = {
  position: 'absolute',
  left: 8,
  top: '50%',
  transform: 'translateY(-50%)',
  pointerEvents: 'none',
  color: 'var(--lk-fg-3)',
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
  marginTop: 3,
  flexWrap: 'wrap',
};

const contextMenuStyle: CSSProperties = {
  position: 'fixed',
  zIndex: 9999,
  background: 'var(--lk-panel-solid)',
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

interface WorkshopExplorerProps {
  resourceType: WorkshopResourceType;
  projectId: string;
  activeResourceId: string | null;
  onSelectResource: (id: string, section?: string) => void;
  onResourceTypeChange?: (type: WorkshopResourceType) => void;
  toast: {
    showSuccess: (msg: string) => void;
    showInfo: (msg: string) => void;
  };
}

export function WorkshopExplorer({ resourceType, projectId, activeResourceId, onSelectResource, onResourceTypeChange, toast }: WorkshopExplorerProps) {
  const [search, setSearch] = useState('');
  const [showNewAgentDialog, setShowNewAgentDialog] = useState(false);
  const [showImportDialog, setShowImportDialog] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<DeleteConfirmState>(null);
  const navigate = useNavigate();
  const utils = trpc.useUtils();
  const { toggleWorkshopExplorerHidden } = useWorkspaceChrome();

  const createAgency = trpc.agencyRouter.createAgency.useMutation({
    onSuccess: (agency) => {
      void utils.agencyRouter.queryAgencies.invalidate();
      void utils.agencyRouter.queryAgenciesByProject.invalidate({ projectId });
      void utils.projectRouter.queryProjectById.invalidate({ id: projectId });
      onSelectResource(agency.id);
      toast.showSuccess(uiText('workshop.agency.created.complete.the.workflow.ab9d48'));
    },
  });
  const createCommand = trpc.commandRouter.createCommand.useMutation({
    onSuccess: (command) => {
      void utils.commandRouter.queryCommands.invalidate({ projectId });
      onSelectResource((command as { id: string }).id);
      toast.showSuccess(uiText('workshop.command.created.complete.the.configuration.c9c635'));
    },
  });
  const saveTool = trpc.customToolRouter.saveTool.useMutation({
    onSuccess: (tool) => {
      void utils.customToolRouter.list.invalidate({ projectId });
      void utils.toolRouter.listScopedTools.invalidate();
      onSelectResource((tool as { ref: string }).ref);
      toast.showSuccess(uiText('workshop.tool.created.configure.and.test.it.before.granting.access.e969d3'));
    },
  });
  const saveToolPack = trpc.customToolRouter.savePack.useMutation({
    onSuccess: (pack) => {
      void utils.customToolRouter.list.invalidate({ projectId });
      void utils.toolRouter.listScopedTools.invalidate();
      onSelectResource(`pack:${(pack as { ref: string }).ref}`);
      toast.showSuccess(uiText('workshop.tool.pack.created.with.an.initial.tool.2e9d4d'));
    },
  });
  const restoreDefaultTools = trpc.toolRouter.restoreDefaultTools.useMutation({
    onSuccess: (result) => {
      void utils.toolRouter.listScopedTools.invalidate();
      void utils.toolRouter.listOfficialPacks.invalidate();
      void utils.toolRouter.queryTools.invalidate();
      void utils.toolGroupRouter.queryToolGroups.invalidate();
      toast.showSuccess(`Tools padrão restauradas em ~/.agents/tools/ (${result.totalTools} tools).`);
    },
  });

  const deleteAgent = trpc.agentRouter.deleteAgent.useMutation({
    onSuccess: (_data, variables) => {
      setDeleteConfirm(null);
      void utils.agentRouter.queryAgents.invalidate();
      void utils.agentRouter.queryAgentsByProject.invalidate({ projectId });
      if (activeResourceId === variables.id) onSelectResource('');
      toast.showInfo(uiText('workshop.agent.deleted.44a628'));
    },
  });
  const deleteAgency = trpc.agencyRouter.deleteAgency.useMutation({
    onSuccess: (_data, variables) => {
      setDeleteConfirm(null);
      void utils.agencyRouter.queryAgencies.invalidate();
      void utils.agencyRouter.queryAgenciesByIds.invalidate();
      void utils.agencyRouter.queryAgenciesByProject.invalidate({ projectId });
      void utils.projectRouter.queryProjectById.invalidate({ id: projectId });
      if (activeResourceId === variables.id) onSelectResource('');
      toast.showInfo(uiText('workshop.agency.deleted.6ac835'));
    },
  });
  const deleteCommand = trpc.commandRouter.deleteCommand.useMutation({
    onSuccess: (_data, variables) => {
      setDeleteConfirm(null);
      void utils.commandRouter.queryCommands.invalidate({ projectId });
      if (activeResourceId === variables.id) onSelectResource('');
      toast.showInfo(uiText('components.command.deleted.716ad5'));
    },
  });
  const deleteTool = trpc.customToolRouter.remove.useMutation({
    onSuccess: () => {
      setDeleteConfirm(null);
      void utils.customToolRouter.list.invalidate({ projectId });
      void utils.toolRouter.listScopedTools.invalidate();
      onSelectResource('');
      toast.showInfo(uiText('components.tool.removed.79dbc6'));
    },
  });
  const deleteToolPack = trpc.customToolRouter.removePack.useMutation({
    onSuccess: () => {
      setDeleteConfirm(null);
      void utils.customToolRouter.list.invalidate({ projectId });
      void utils.toolRouter.listScopedTools.invalidate();
      onSelectResource('');
      toast.showInfo(uiText('components.tool.pack.removed.e299ee'));
    },
  });
  const deleteDotAgentsTool = trpc.toolRouter.deleteScopedTool.useMutation({
    onSuccess: () => {
      setDeleteConfirm(null);
      void utils.toolRouter.listScopedTools.invalidate();
      void utils.toolRouter.listOfficialPacks.invalidate();
      void utils.toolRouter.queryTools.invalidate();
      void utils.toolGroupRouter.queryToolGroups.invalidate();
      void utils.customToolRouter.list.invalidate();
      onSelectResource('');
      toast.showInfo(uiText('components.tool.removed.79dbc6'));
    },
  });
  const deleteDotAgentsPack = trpc.toolRouter.deleteToolPack.useMutation({
    onSuccess: () => {
      setDeleteConfirm(null);
      void utils.toolRouter.listScopedTools.invalidate();
      void utils.toolRouter.listOfficialPacks.invalidate();
      void utils.toolRouter.queryTools.invalidate();
      void utils.toolGroupRouter.queryToolGroups.invalidate();
      void utils.customToolRouter.list.invalidate();
      onSelectResource('');
      toast.showInfo(uiText('components.tool.pack.removed.e299ee'));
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
    else if (type === 'tools') {
      const parsedTool = parseDotAgentsToolId(id);
      const parsedPack = parseDotAgentsPackId(id);
      if (parsedTool) {
        deleteDotAgentsTool.mutate({
          scope: parsedTool.scope,
          projectId: parsedTool.scope === 'project' ? projectId : null,
          slug: parsedTool.slug,
          packSlug: parsedTool.packSlug,
        });
      } else if (parsedPack) {
        deleteDotAgentsPack.mutate({
          scope: parsedPack.scope,
          projectId: parsedPack.scope === 'project' ? projectId : null,
          slug: parsedPack.slug,
        });
      } else if (id.startsWith('pack:')) {
        deleteToolPack.mutate({ projectId, packRef: id.slice(5), force: false });
      } else {
        deleteTool.mutate({ projectId, toolRef: id, force: false });
      }
    }
  }, [deleteConfirm, deleteAgent, deleteAgency, deleteCommand, deleteTool, deleteToolPack, deleteDotAgentsTool, deleteDotAgentsPack, projectId]);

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
        name: uiText('agencies.new.agency.e28757'),
        description: uiText('components.describe.this.workflow.s.purpose.9b2197'),
        projectId,
      });
      return;
    }
    if (resourceType === 'commands') {
      createCommand.mutate({
        name: uiText('projects.new.command.cd4c7d'),
        description: uiText('workshop.describe.what.this.command.does.f58b2e'),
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

  const typeConfig = WORKSHOP_RESOURCE_TYPES.find((t) => t.id === resourceType) ?? WORKSHOP_RESOURCE_TYPES[0];
  void toggleWorkshopExplorerHidden;

  return (
    <aside
      className={harnessStyles.workshopExplorer}
      aria-label={uiText('workshop.explorer.175ffa', {
        value0: typeConfig.label,
      })}
      data-workshop-explorer
    >
      {onResourceTypeChange ? (
        <nav className={harnessStyles.workshopTypes} aria-label={uiText('components.workshop.resource.types.dde1fc')}>
          {WORKSHOP_RESOURCE_TYPES.map((type) => {
            const active = type.id === resourceType;
            return (
              <button
                key={type.id}
                type="button"
                className={`${harnessStyles.workshopType} ${active ? harnessStyles.workshopTypeActive : ''}`}
                aria-current={active ? 'page' : undefined}
                aria-label={type.label}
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
            placeholder={uiText('workshop.search.cedadf', {
              value0: typeConfig.label.toLowerCase(),
            })}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ paddingLeft: 30, boxSizing: 'border-box', width: '100%' }}
            className={harnessStyles.workshopSearch}
            aria-label={uiText('workshop.search.8a4181', {
              value0: typeConfig.label.toLowerCase(),
            })}
          />
        </div>
      </div>

      <ExplorerList
        resourceType={resourceType}
        projectId={projectId}
        activeResourceId={activeResourceId}
        onSelectResource={onSelectResource}
        search={search}
        onContextMenu={handleContextMenu}
      />

      <div className={harnessStyles.workshopFooter}>
        {resourceType === 'agents' || resourceType === 'agencies' ? (
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={() => setShowImportDialog(true)}
            aria-label={uiText('workshop.import.57eba6', {
              value0: typeConfig.labelSingular.toLowerCase(),
            })}
            style={{ height: 28, width: 28 }}
          >
            <Icon name="FolderImport" size="sm" />
          </Button>
        ) : null}
        {resourceType === 'tools' ? (
          <>
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              onClick={() => navigate('/console/market')}
              aria-label={uiText('workshop.openMarketplace')}
              title={uiText('workshop.openMarketplace')}
              style={{ height: 28, width: 28 }}
            >
              <Icon name="Market" size="sm" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              onClick={() => restoreDefaultTools.mutate({ overwriteExisting: false })}
              aria-label={uiText('workshop.restoreDefaultTools')}
              title={uiText('workshop.restoreDefaultTools')}
              disabled={restoreDefaultTools.isPending}
              style={{ height: 28, width: 28 }}
            >
              <Icon name="Refresh" size="sm" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              onClick={handleCreatePack}
              aria-label={uiText('workshop.create.tool.pack.85fdd4')}
              title={uiText('workshop.create.tool.pack.85fdd4')}
              disabled={saveToolPack.isPending}
              style={{ height: 28, width: 28 }}
            >
              <Icon name="Tool" size="sm" />
            </Button>
          </>
        ) : null}
        <Button
          variant="primary"
          size="sm"
          iconOnly
          onClick={handleCreate}
          aria-label={uiText('workshop.create.65fcd4', {
            value0: typeConfig.labelSingular,
          })}
          disabled={createAgency.isPending || createCommand.isPending}
          style={{ height: 28, width: 28 }}
        >
          <Icon name="Plus" size="sm" />
        </Button>
      </div>

      {showNewAgentDialog && (
        <NewAgentDialog
          scopeProjectId={projectId}
          onCreated={(agentId, section) => {
            onSelectResource(agentId, section);
            setShowNewAgentDialog(false);
          }}
          onClose={() => setShowNewAgentDialog(false)}
        />
      )}

      {showImportDialog && (resourceType === 'agents' || resourceType === 'agencies') && (
        <WorkshopImportDialog
          resourceType={resourceType}
          projectId={projectId}
          onImported={(resourceId, copyReport) => {
            onSelectResource(resourceId);
            toast.showSuccess(resourceType === 'agents' ? describeAgentCopy(copyReport) : uiText('workshop.agency.imported.successfully.b31df3'));
          }}
          onClose={() => setShowImportDialog(false)}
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

      {deleteConfirm && (
        <DeleteConfirmDialog
          projectId={projectId}
          resourceId={deleteConfirm.id}
          name={deleteConfirm.name}
          type={deleteConfirm.type}
          onConfirm={handleConfirmDelete}
          onCancel={handleCancelDelete}
          isPending={
            deleteAgent.isPending ||
            deleteAgency.isPending ||
            deleteCommand.isPending ||
            deleteTool.isPending ||
            deleteToolPack.isPending ||
            deleteDotAgentsTool.isPending ||
            deleteDotAgentsPack.isPending
          }
          errorMessage={
            deleteAgent.error?.message ??
            deleteAgency.error?.message ??
            deleteCommand.error?.message ??
            deleteTool.error?.message ??
            deleteToolPack.error?.message ??
            deleteDotAgentsTool.error?.message ??
            deleteDotAgentsPack.error?.message
          }
        />
      )}
    </aside>
  );
}

interface ExplorerListProps {
  resourceType: WorkshopResourceType;
  projectId: string;
  activeResourceId: string | null;
  onSelectResource: (id: string) => void;
  search: string;
  onContextMenu: (e: React.MouseEvent, id: string, name: string, isProtected: boolean) => void;
}

function ExplorerList({ resourceType, projectId, activeResourceId, onSelectResource, search, onContextMenu }: ExplorerListProps) {
  switch (resourceType) {
    case 'agents':
      return (
        <AgentExplorerList
          projectId={projectId}
          activeResourceId={activeResourceId}
          onSelectResource={onSelectResource}
          search={search}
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
  onContextMenu,
}: {
  projectId: string;
  activeResourceId: string | null;
  onSelectResource: (id: string) => void;
  search: string;
  onContextMenu: (e: React.MouseEvent, id: string, name: string, isProtected: boolean) => void;
}) {
  const [scopeFilter, setScopeFilter] = useState<'all' | 'user' | 'project'>('all');
  const scopedQuery = trpc.toolRouter.listScopedTools.useQuery({ projectId });

  const grouped = useMemo(() => {
    const query = search.trim().toLowerCase();
    const rawPacks = (scopedQuery.data?.packs ?? []).filter((pack) => scopeFilter === 'all' || pack.scope === scopeFilter);
    const rawTools = (scopedQuery.data?.tools ?? []).filter((tool) => {
      if (scopeFilter !== 'all' && tool.scope !== scopeFilter) return false;
      if (!query) return true;
      const def = tool.definition as Record<string, unknown>;
      const hay =
        `${tool.slug} ${String(def.name ?? '')} ${String(def.display_name ?? '')} ${String(def.description ?? '')} ${tool.packSlug ?? ''}`.toLowerCase();
      return hay.includes(query);
    });

    const packMap = new Map<
      string,
      {
        key: string;
        scope: 'user' | 'project';
        slug: string;
        name: string;
        description: string;
        tools: typeof rawTools;
      }
    >();

    for (const pack of rawPacks) {
      const key = `${pack.scope}:${pack.slug}`;
      const def = pack.definition as Record<string, unknown>;
      packMap.set(key, {
        key,
        scope: pack.scope,
        slug: pack.slug,
        name: String(def.name ?? pack.slug),
        description: String(def.description ?? ''),
        tools: [],
      });
    }

    const standalone: typeof rawTools = [];
    for (const tool of rawTools) {
      if (!tool.packSlug) {
        standalone.push(tool);
        continue;
      }
      const key = `${tool.scope}:${tool.packSlug}`;
      let bucket = packMap.get(key);
      if (!bucket) {
        bucket = {
          key,
          scope: tool.scope,
          slug: tool.packSlug,
          name: tool.packSlug,
          description: '',
          tools: [],
        };
        packMap.set(key, bucket);
      }
      bucket.tools.push(tool);
    }

    const packBuckets = [...packMap.values()]
      .filter((bucket) => {
        if (!query) return true;
        return bucket.tools.length > 0 || `${bucket.name} ${bucket.slug} ${bucket.description}`.toLowerCase().includes(query);
      })
      .sort((a, b) => {
        if (a.scope !== b.scope) return a.scope === 'project' ? -1 : 1;
        return a.name.localeCompare(b.name);
      });

    return { packBuckets, standalone };
  }, [scopedQuery.data, scopeFilter, search]);

  if (scopedQuery.isLoading)
    return (
      <div style={{ padding: 20, textAlign: 'center' }}>
        <InlineStatus icon="Refresh" compact>
          {uiText('components.loading.9e0a40')}
        </InlineStatus>
      </div>
    );
  if (scopedQuery.isError)
    return (
      <div style={{ padding: 12 }}>
        <EmptyState
          icon="X"
          title={uiText('connectors.error.8dba36')}
          description={scopedQuery.error?.message || uiText('workshop.no.tools.1b1707')}
          actions={[{ label: uiText('components.try.again.04fc24'), variant: 'secondary', onClick: () => void scopedQuery.refetch() }]}
          density="panel"
          tone="error"
        />
      </div>
    );

  const hasAny = grouped.packBuckets.length > 0 || grouped.standalone.length > 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <div style={{ display: 'flex', gap: 4, padding: '0 14px 8px', flexShrink: 0 }}>
        {(
          [
            { id: 'all', label: 'Todas' },
            { id: 'user', label: '~/.agents' },
            { id: 'project', label: 'Projeto' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setScopeFilter(tab.id)}
            style={{
              flex: 1,
              padding: '4px 6px',
              fontSize: 11,
              fontWeight: scopeFilter === tab.id ? 600 : 500,
              borderRadius: 6,
              border: '1px solid var(--lk-border)',
              background: scopeFilter === tab.id ? 'var(--lk-accent-soft)' : 'transparent',
              color: scopeFilter === tab.id ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
              cursor: 'pointer',
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {!hasAny ? (
        <div style={{ padding: 12 }}>
          <EmptyState icon="Tool" title={uiText('workshop.no.tools.1b1707')} description={uiText('workshop.noToolsInScope')} density="panel" />
        </div>
      ) : (
        <div className={harnessStyles.workshopList} role="group" aria-label={uiText('components.tool.list.f4358c')}>
          {grouped.packBuckets.map((bucket) => {
            const packId = encodeDotAgentsPackId(bucket.scope, bucket.slug);
            return (
              <div key={bucket.key} style={{ marginBottom: 8 }}>
                <ResourceListItem
                  id={packId}
                  name={bucket.name}
                  description={bucket.description || `.agents/tools/${bucket.slug}/`}
                  isActive={activeResourceId === packId}
                  onSelect={onSelectResource}
                  badges={[
                    { label: bucket.scope === 'project' ? 'Projeto' : 'Global', tone: bucket.scope === 'project' ? 'ok' : 'accent' },
                    { label: `${bucket.tools.length} tools` },
                  ]}
                  onContextMenu={(event) => onContextMenu(event, packId, bucket.name, false)}
                />
                <div style={{ paddingLeft: 10 }}>
                  {bucket.tools.map((tool) => {
                    const def = tool.definition as Record<string, unknown>;
                    const toolId = encodeDotAgentsToolId(tool.scope, tool.packSlug, tool.slug);
                    const name = String(def.display_name ?? def.name ?? tool.slug);
                    const enabled = def.enabled !== false;
                    return (
                      <ResourceListItem
                        key={toolId}
                        id={toolId}
                        name={name}
                        description={String(def.description ?? '')}
                        isActive={activeResourceId === toolId}
                        onSelect={onSelectResource}
                        badges={[
                          { label: String(def.kind ?? 'builtin') },
                          ...(tool.overridesGlobal ? [{ label: 'override', tone: 'accent' as const }] : []),
                          ...(!enabled ? [{ label: 'off', tone: 'warn' as const }] : []),
                        ]}
                        onContextMenu={(event) => onContextMenu(event, toolId, name, false)}
                      />
                    );
                  })}
                </div>
              </div>
            );
          })}

          {grouped.standalone.length > 0 ? (
            <div>
              <div
                style={{
                  padding: '6px 10px 2px',
                  fontSize: 10,
                  fontWeight: 700,
                  letterSpacing: '0.04em',
                  color: 'var(--lk-fg-3)',
                }}
              >
                {uiText('workshop.standaloneTools')}
              </div>
              {grouped.standalone.map((tool) => {
                const def = tool.definition as Record<string, unknown>;
                const toolId = encodeDotAgentsToolId(tool.scope, null, tool.slug);
                const name = String(def.display_name ?? def.name ?? tool.slug);
                const enabled = def.enabled !== false;
                return (
                  <ResourceListItem
                    key={toolId}
                    id={toolId}
                    name={name}
                    description={String(def.description ?? '')}
                    isActive={activeResourceId === toolId}
                    onSelect={onSelectResource}
                    badges={[
                      { label: tool.scope === 'project' ? 'Projeto' : 'Global', tone: tool.scope === 'project' ? 'ok' : 'accent' },
                      { label: String(def.kind ?? 'builtin') },
                      ...(!enabled ? [{ label: 'off', tone: 'warn' as const }] : []),
                    ]}
                    onContextMenu={(event) => onContextMenu(event, toolId, name, false)}
                  />
                );
              })}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

function AgentExplorerList({
  projectId,
  activeResourceId,
  onSelectResource,
  search,
  onContextMenu,
}: {
  projectId: string;
  activeResourceId: string | null;
  onSelectResource: (id: string) => void;
  search: string;
  onContextMenu: (e: React.MouseEvent, id: string, name: string, isProtected: boolean) => void;
}) {
  const agentsQuery = trpc.agentRouter.queryAgentsByProject.useQuery({ projectId }, { staleTime: 30_000 });
  const agents = useMemo(() => {
    const all = agentsQuery.data ?? [];
    if (!search.trim()) return all;
    const term = search.toLowerCase();
    return all.filter((a) => a.name.toLowerCase().includes(term) || (a.description ?? '').toLowerCase().includes(term));
  }, [agentsQuery.data, search]);

  if (agentsQuery.isLoading) {
    return (
      <div style={{ padding: 20, textAlign: 'center' }}>
        <InlineStatus icon="Refresh" compact>
          {uiText('components.loading.9e0a40')}
        </InlineStatus>
      </div>
    );
  }

  if (agentsQuery.isError) {
    return (
      <div style={{ padding: 12 }}>
        <EmptyState
          icon="X"
          title={uiText('connectors.error.8dba36')}
          description={agentsQuery.error?.message || uiText('workshop.failed.to.load.agents.1d089b')}
          actions={[{ label: uiText('components.try.again.04fc24'), variant: 'secondary', onClick: () => void agentsQuery.refetch() }]}
          density="panel"
          tone="error"
        />
      </div>
    );
  }

  if (agents.length === 0) {
    return (
      <div style={{ padding: 12 }}>
        <EmptyState
          icon="Agents"
          title={search ? uiText('code.no.results.44deb7') : uiText('components.no.agents.437fc6')}
          description={search ? uiText('components.adjust.your.search.70fbbd') : uiText('workshop.create.an.agent.to.get.started.c47ded')}
          density="panel"
        />
      </div>
    );
  }

  return (
    <div className={harnessStyles.workshopList} role="group" aria-label={uiText('workshop.agent.list.a50f8c')}>
      {agents.map((agent) => {
        const isProtected = isNativeAgentIdentity(agent);
        const badges: Array<{ label: string; tone?: 'neutral' | 'accent' | 'ok' }> = [
          agent.scopeProjectId ? { label: 'Projeto', tone: 'ok' } : { label: 'Global', tone: 'neutral' },
        ];
        if (agent.type === 'system') badges.push({ label: uiText('components.system.c00416'), tone: 'accent' });
        if (agent.acpProvider) badges.push({ label: 'ACP', tone: 'accent' });
        return (
          <ResourceListItem
            key={agent.id}
            id={agent.id}
            name={agent.name}
            description={agent.description}
            isActive={agent.id === activeResourceId}
            onSelect={onSelectResource}
            badges={badges}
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
  onContextMenu,
}: {
  projectId: string;
  activeResourceId: string | null;
  onSelectResource: (id: string) => void;
  search: string;
  onContextMenu: (e: React.MouseEvent, id: string, name: string, isProtected: boolean) => void;
}) {
  const agenciesQuery = trpc.agencyRouter.queryAgenciesByProject.useQuery({ projectId }, { staleTime: 30_000 });
  const agencies = useMemo(() => {
    const all = agenciesQuery.data ?? [];
    if (!search.trim()) return all;
    const term = search.toLowerCase();
    return all.filter((a) => a.name.toLowerCase().includes(term) || (a.description ?? '').toLowerCase().includes(term));
  }, [agenciesQuery.data, search]);

  if (agenciesQuery.isLoading) {
    return (
      <div style={{ padding: 20, textAlign: 'center' }}>
        <InlineStatus icon="Refresh" compact>
          {uiText('components.loading.9e0a40')}
        </InlineStatus>
      </div>
    );
  }

  if (agenciesQuery.isError) {
    return (
      <div style={{ padding: 12 }}>
        <EmptyState
          icon="X"
          title={uiText('connectors.error.8dba36')}
          description={agenciesQuery.error?.message || uiText('workshop.failed.to.load.agencies.adc912')}
          actions={[{ label: uiText('components.try.again.04fc24'), variant: 'secondary', onClick: () => void agenciesQuery.refetch() }]}
          density="panel"
          tone="error"
        />
      </div>
    );
  }

  if (agencies.length === 0) {
    return (
      <div style={{ padding: 12 }}>
        <EmptyState
          icon="Agency"
          title={search ? uiText('code.no.results.44deb7') : uiText('components.no.agencies.0cc9ab')}
          description={search ? uiText('components.adjust.your.search.70fbbd') : uiText('workshop.create.an.agency.to.get.started.01ec5e')}
          density="panel"
        />
      </div>
    );
  }

  return (
    <div className={harnessStyles.workshopList} role="group" aria-label={uiText('workshop.agency.list.6321aa')}>
      {agencies.map((agency) => {
        const scopedProjectId = (agency as { projectId?: string | null }).projectId;
        return (
          <ResourceListItem
            key={agency.id}
            id={agency.id}
            name={agency.name}
            description={agency.description}
            isActive={agency.id === activeResourceId}
            onSelect={onSelectResource}
            badges={[scopedProjectId ? { label: 'Projeto', tone: 'ok' } : { label: 'Global', tone: 'neutral' }]}
            onContextMenu={(e) => onContextMenu(e, agency.id, agency.name, false)}
          />
        );
      })}
    </div>
  );
}

function CommandExplorerList({
  projectId,
  activeResourceId,
  onSelectResource,
  search,
  onContextMenu,
}: {
  projectId: string;
  activeResourceId: string | null;
  onSelectResource: (id: string) => void;
  search: string;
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

  if (commandsQuery.isLoading) {
    return (
      <div style={{ padding: 20, textAlign: 'center' }}>
        <InlineStatus icon="Refresh" compact>
          {uiText('components.loading.9e0a40')}
        </InlineStatus>
      </div>
    );
  }

  if (commandsQuery.isError) {
    return (
      <div style={{ padding: 12 }}>
        <EmptyState
          icon="X"
          title={uiText('connectors.error.8dba36')}
          description={commandsQuery.error?.message || uiText('workshop.failed.to.load.commands.d789f5')}
          actions={[{ label: uiText('components.try.again.04fc24'), variant: 'secondary', onClick: () => void commandsQuery.refetch() }]}
          density="panel"
          tone="error"
        />
      </div>
    );
  }

  if (commands.length === 0) {
    return (
      <div style={{ padding: 12 }}>
        <EmptyState
          icon="Terminal"
          title={search ? uiText('code.no.results.44deb7') : uiText('workshop.no.commands.72d3a6')}
          description={search ? uiText('components.adjust.your.search.70fbbd') : uiText('workshop.create.a.command.to.get.started.d256fa')}
          density="panel"
        />
      </div>
    );
  }

  return (
    <div className={harnessStyles.workshopList} role="group" aria-label={uiText('components.command.list.45a1e7')}>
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
  badges: Array<{ label: string; tone?: 'neutral' | 'accent' | 'ok' | 'warn' | 'err' }>;
  onContextMenu?: (e: React.MouseEvent) => void;
}

function ResourceListItem({ id, name, description, isActive, onSelect, badges, onContextMenu }: ResourceListItemProps) {
  return (
    <div style={{ display: 'flex', alignItems: 'stretch', minWidth: 0 }}>
      <button
        type="button"
        aria-pressed={isActive}
        onClick={() => onSelect(id)}
        onContextMenu={onContextMenu}
        style={{ flex: 1, minWidth: 0, textAlign: 'left', display: 'flex', flexDirection: 'column', gap: 3 }}
        className={`${harnessStyles.workshopItem} ${isActive ? harnessStyles.workshopItemActive : ''}`}
      >
        <span style={itemNameStyle}>{name || uiText('components.unnamed.54e5aa')}</span>
        {description && <span style={itemMetaStyle}>{description}</span>}
        {badges.length > 0 && (
          <span style={itemBadgeRowStyle}>
            {badges.map((badge) => (
              <EditorialBadge key={badge.label} tone={badge.tone ?? 'neutral'}>
                {badge.label}
              </EditorialBadge>
            ))}
          </span>
        )}
      </button>
      {onContextMenu && (
        <button
          type="button"
          aria-label={uiText('harness.implementation.actions', { name })}
          title={uiText('harness.implementation.actions', { name })}
          onClick={onContextMenu}
          style={{
            border: 0,
            background: 'transparent',
            color: 'var(--lk-fg-3)',
            cursor: 'pointer',
            padding: '0 6px',
          }}
        >
          ⋯
        </button>
      )}
    </div>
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

        {uiText('components.delete.ee4f5a')}
      </button>
    </div>
  );
}

function DeleteConfirmDialog({
  projectId,
  resourceId,
  name,
  type,
  onConfirm,
  onCancel,
  isPending,
  errorMessage,
}: {
  projectId: string;
  resourceId: string;
  name: string;
  type: WorkshopResourceType;
  onConfirm: () => void;
  onCancel: () => void;
  isPending: boolean;
  errorMessage?: string;
}) {
  const isTool = type === 'tools';
  const isPack = isTool && resourceId.startsWith('pack:');
  const toolDependencies = trpc.customToolRouter.dependencies.useQuery(
    { projectId, toolRef: resourceId },
    { enabled: isTool && !isPack, retry: false, staleTime: 0 },
  );
  const packDependencies = trpc.customToolRouter.packDependencies.useQuery(
    { projectId, packRef: resourceId.slice(5) },
    { enabled: isPack, retry: false, staleTime: 0 },
  );
  const dependencyQuery = isPack ? packDependencies : toolDependencies;
  const checkingDependencies = isTool && dependencyQuery.isLoading;
  const dependencyError = isTool ? dependencyQuery.error : null;
  const dependencyRows = isPack ? (packDependencies.data?.tools ?? []) : toolDependencies.data ? [{ ref: resourceId, name, ...toolDependencies.data }] : [];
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
        <span style={dialogTitleStyle}>
          {uiText('components.are.you.sure.you.want.to.delete.aaa0cb')}
          {name}
          {uiText('components.message.2986cc')}
        </span>
        <span style={dialogDescStyle}>
          {type === 'tools'
            ? uiText('workshop.identity.version.and.digest.are.immutable.removal.without.force.8931d2')
            : uiText('workshop.removal.is.blocked.when.workflows.tasks.or.triggers.depend.236a07')}
        </span>
        {checkingDependencies ? <span role="status">{uiText('workshop.checking.dependencies.46001b')}</span> : null}
        {dependencyError ? (
          <div role="alert">
            {dependencyError.message}
            <button type="button" onClick={() => void dependencyQuery.refetch()}>
              {uiText('components.try.again.04fc24')}
            </button>
          </div>
        ) : null}
        {isTool && !checkingDependencies && !dependencyError ? (
          <div
            role="group"
            aria-label={uiText('workshop.removal.dependencies.e1f421')}
            style={{
              maxHeight: 240,
              overflowY: 'auto',
              overflowWrap: 'anywhere',
            }}
          >
            {dependencyRows.map((row) => (
              <div key={row.ref}>
                <strong>{row.name}</strong>
                {row.grantedAgents.length || row.dependentTools.length || row.dependentPacks.length ? (
                  <ul>
                    {row.grantedAgents.map((id) => (
                      <li key={`agent:${id}`}>
                        {uiText('projects.agent.3a0889')} {id}
                      </li>
                    ))}
                    {row.dependentTools.map((tool) => (
                      <li key={`tool:${tool.ref}`}>
                        Tool: {tool.name} ({tool.ref})
                      </li>
                    ))}
                    {row.dependentPacks.map((pack) => (
                      <li key={`pack:${pack.ref}`}>
                        Pack: {pack.name} ({pack.ref})
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>{uiText('workshop.no.external.dependents.6f66c5')}</p>
                )}
              </div>
            ))}
          </div>
        ) : null}
        {errorMessage ? <span style={{ ...dialogDescStyle, color: 'var(--lk-err)' }}>{errorMessage}</span> : null}
        <div style={dialogActionsStyle}>
          <button type="button" style={dialogCancelBtnStyle} onClick={onCancel} disabled={isPending}>
            {uiText('components.cancel.c111e0')}
          </button>
          <button type="button" style={dialogDeleteBtnStyle} onClick={onConfirm} disabled={isPending || checkingDependencies || Boolean(dependencyError)}>
            {isPending ? uiText('workshop.validating.dependencies.d96398') : uiText('components.delete.ee4f5a')}
          </button>
        </div>
      </div>
    </div>
  );
}
