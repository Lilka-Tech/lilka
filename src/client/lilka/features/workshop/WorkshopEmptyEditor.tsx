import type { CSSProperties } from 'react';
import { useMemo, useState } from 'react';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { NewAgentDialog } from '@/client/lilka/features/console/views/AgentsView/NewAgentDialog';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { describeAgentCopy } from '@/client/lilka/utils/agentPresentation';
import { WorkshopImportDialog } from './WorkshopImportDialog';
import { WORKSHOP_RESOURCE_TYPES, type WorkshopResourceType } from './workshop.types';

const rootStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 24,
  background: 'var(--lk-bg-2)',
};

interface WorkshopEmptyEditorProps {
  resourceType: WorkshopResourceType;
  projectId: string;
  onResourceCreated: (id: string, section?: string) => void;
  toast: {
    showSuccess: (msg: string) => void;
    showInfo: (msg: string) => void;
  };
}

function supportsImport(resourceType: WorkshopResourceType): resourceType is 'agents' | 'agencies' {
  return resourceType === 'agents' || resourceType === 'agencies';
}

export function WorkshopEmptyEditor({ resourceType, projectId, onResourceCreated, toast }: WorkshopEmptyEditorProps) {
  const [showNewAgentDialog, setShowNewAgentDialog] = useState(false);
  const [showImportDialog, setShowImportDialog] = useState(false);
  const utils = trpc.useUtils();
  const config = WORKSHOP_RESOURCE_TYPES.find((t) => t.id === resourceType) ?? WORKSHOP_RESOURCE_TYPES[0];

  const agentsQuery = trpc.agentRouter.queryAgentsByProject.useQuery({ projectId }, { enabled: resourceType === 'agents', staleTime: 30_000 });
  // NOTE(Phase F — Decision Card v2): the Workshop "engines" resource was removed in Phase D. The
  // 'engines' branch is now inert; Phase F drops it from WORKSHOP_RESOURCE_TYPES entirely.
  const enginesQuery = { data: [] as unknown[], isLoading: false } as const;
  const agenciesQuery = trpc.agencyRouter.queryAgenciesByProject.useQuery({ projectId }, { enabled: resourceType === 'agencies', staleTime: 30_000 });
  const commandsQuery = trpc.commandRouter.queryCommands.useQuery({ projectId }, { enabled: resourceType === 'commands', staleTime: 10_000 });
  const toolsQuery = trpc.customToolRouter.list.useQuery({ projectId }, { enabled: resourceType === 'tools', staleTime: 30_000 });

  const isLoading =
    (resourceType === 'agents' && agentsQuery.isLoading) ||
    (resourceType === 'engines' && enginesQuery.isLoading) ||
    (resourceType === 'agencies' && agenciesQuery.isLoading) ||
    (resourceType === 'commands' && commandsQuery.isLoading) ||
    (resourceType === 'tools' && toolsQuery.isLoading);

  const isEmpty = useMemo(() => {
    switch (resourceType) {
      case 'agents':
        return (agentsQuery.data ?? []).length === 0;
      case 'engines':
        return (enginesQuery.data ?? []).length === 0;
      case 'agencies':
        return (agenciesQuery.data ?? []).length === 0;
      case 'commands':
        return (commandsQuery.data ?? []).length === 0;
      case 'tools':
        return (toolsQuery.data?.tools?.length ?? 0) + (toolsQuery.data?.packs?.length ?? 0) === 0;
    }
  }, [agenciesQuery.data, agentsQuery.data, enginesQuery.data, commandsQuery.data, resourceType, toolsQuery.data]);

  const createAgency = trpc.agencyRouter.createAgency.useMutation({
    onSuccess: (agency) => {
      void utils.agencyRouter.queryAgencies.invalidate();
      void utils.agencyRouter.queryAgenciesByProject.invalidate({ projectId });
      void utils.projectRouter.queryProjectById.invalidate({ id: projectId });
      onResourceCreated(agency.id);
      toast.showSuccess(uiText('workshop.agency.created.complete.the.workflow.ab9d48'));
    },
  });
  const createCommand = trpc.commandRouter.createCommand.useMutation({
    onSuccess: (command) => {
      void utils.commandRouter.queryCommands.invalidate({ projectId });
      onResourceCreated((command as { id: string }).id);
      toast.showSuccess(uiText('workshop.command.created.complete.the.configuration.c9c635'));
    },
  });
  // NOTE(Phase F — Decision Card v2): engine creation was removed with the Workshop Engine resource.
  const createEngine = { mutate: (_input: { projectId: string; name: string; description: string }) => undefined };
  const saveTool = trpc.customToolRouter.saveTool.useMutation({
    onSuccess: (tool) => {
      void utils.customToolRouter.list.invalidate({ projectId });
      onResourceCreated((tool as { ref: string }).ref);
      toast.showSuccess(uiText('workshop.tool.created.configure.and.test.it.before.granting.access.e969d3'));
    },
  });

  const handleCreate = () => {
    if (resourceType === 'agents') {
      setShowNewAgentDialog(true);
      return;
    }
    if (resourceType === 'engines') {
      createEngine.mutate({ projectId, name: 'Nova engine System 1', description: '' });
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

  if (isLoading) {
    return (
      <div style={rootStyle}>
        <InlineStatus icon="Refresh" compact>
          {uiText('components.loading.9e0a40')}
        </InlineStatus>
      </div>
    );
  }

  return (
    <div style={{ ...rootStyle, flexDirection: 'column' }}>
      <EmptyState
        icon={config.icon as IconName}
        title={uiText(isEmpty ? 'workshop.emptyResource' : 'workshop.selectResource', { resource: config.labelSingular.toLowerCase() })}
        description={
          isEmpty
            ? uiText('workshop.createResource', { resource: config.labelSingular.toLowerCase() })
            : uiText('workshop.choose.an.item.from.the.list.to.view.and.db2983')
        }
        density="fill"
        actions={
          isEmpty
            ? [
                ...(supportsImport(resourceType)
                  ? [
                      {
                        label: uiText('workshop.importResource', { resource: config.labelSingular.toLowerCase() }),
                        variant: 'secondary' as const,
                        onClick: () => setShowImportDialog(true),
                      },
                    ]
                  : []),
                {
                  label: uiText('workshop.create.65fcd4', { value0: config.labelSingular.toLowerCase() }),
                  variant: 'primary' as const,
                  onClick: handleCreate,
                },
              ]
            : undefined
        }
      />

      {showNewAgentDialog ? (
        <NewAgentDialog
          scopeProjectId={projectId}
          onCreated={(agentId, section) => {
            onResourceCreated(agentId, section);
            setShowNewAgentDialog(false);
          }}
          onClose={() => setShowNewAgentDialog(false)}
        />
      ) : null}

      {showImportDialog && supportsImport(resourceType) ? (
        <WorkshopImportDialog
          resourceType={resourceType}
          projectId={projectId}
          onImported={(resourceId, copyReport) => {
            onResourceCreated(resourceId);
            toast.showSuccess(resourceType === 'agents' ? describeAgentCopy(copyReport) : uiText('workshop.agency.imported.successfully.b31df3'));
          }}
          onClose={() => setShowImportDialog(false)}
        />
      ) : null}
    </div>
  );
}
