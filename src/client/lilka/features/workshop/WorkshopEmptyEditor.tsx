import type { CSSProperties } from 'react';
import { useMemo, useState } from 'react';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { NewAgentDialog } from '@/client/lilka/features/console/views/AgentsView/NewAgentDialog';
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
  onResourceCreated: (id: string) => void;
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
  const feminine = resourceType === 'agencies' || resourceType === 'tools';
  const config = WORKSHOP_RESOURCE_TYPES.find((t) => t.id === resourceType) ?? WORKSHOP_RESOURCE_TYPES[0];

  const agentsQuery = trpc.agentRouter.queryAgentsByProject.useQuery({ projectId }, { enabled: resourceType === 'agents', staleTime: 30_000 });
  const agenciesQuery = trpc.agencyRouter.queryAgenciesByProject.useQuery({ projectId }, { enabled: resourceType === 'agencies', staleTime: 30_000 });
  const commandsQuery = trpc.commandRouter.queryCommands.useQuery({ projectId }, { enabled: resourceType === 'commands', staleTime: 10_000 });
  const toolsQuery = trpc.customToolRouter.list.useQuery({ projectId }, { enabled: resourceType === 'tools', staleTime: 30_000 });

  const isLoading =
    (resourceType === 'agents' && agentsQuery.isLoading) ||
    (resourceType === 'agencies' && agenciesQuery.isLoading) ||
    (resourceType === 'commands' && commandsQuery.isLoading) ||
    (resourceType === 'tools' && toolsQuery.isLoading);

  const isEmpty = useMemo(() => {
    switch (resourceType) {
      case 'agents':
        return (agentsQuery.data ?? []).length === 0;
      case 'agencies':
        return (agenciesQuery.data ?? []).length === 0;
      case 'commands':
        return (commandsQuery.data ?? []).length === 0;
      case 'tools':
        return (toolsQuery.data?.tools?.length ?? 0) + (toolsQuery.data?.packs?.length ?? 0) === 0;
    }
  }, [agenciesQuery.data, agentsQuery.data, commandsQuery.data, resourceType, toolsQuery.data]);

  const createAgency = trpc.agencyRouter.createAgency.useMutation({
    onSuccess: (agency) => {
      void utils.agencyRouter.queryAgencies.invalidate();
      void utils.agencyRouter.queryAgenciesByProject.invalidate({ projectId });
      void utils.projectRouter.queryProjectById.invalidate({ id: projectId });
      onResourceCreated(agency.id);
      toast.showSuccess('Agência criada. Complete o fluxo.');
    },
  });
  const createCommand = trpc.commandRouter.createCommand.useMutation({
    onSuccess: (command) => {
      void utils.commandRouter.queryCommands.invalidate({ projectId });
      onResourceCreated((command as { id: string }).id);
      toast.showSuccess('Comando criado. Complete a configuração.');
    },
  });
  const saveTool = trpc.customToolRouter.saveTool.useMutation({
    onSuccess: (tool) => {
      void utils.customToolRouter.list.invalidate({ projectId });
      onResourceCreated((tool as { ref: string }).ref);
      toast.showSuccess('Tool criada. Configure e teste antes de concedê-la a um agente.');
    },
  });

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

  if (isLoading) {
    return (
      <div style={rootStyle}>
        <InlineStatus icon="Refresh" compact>
          Carregando...
        </InlineStatus>
      </div>
    );
  }

  return (
    <div style={rootStyle}>
      <EmptyState
        icon={config.icon as IconName}
        title={
          isEmpty
            ? `${feminine ? 'Nenhuma' : 'Nenhum'} ${config.labelSingular.toLowerCase()} neste projeto`
            : `Selecione ${feminine ? 'uma' : 'um'} ${config.labelSingular.toLowerCase()}`
        }
        description={
          isEmpty
            ? `Crie ou importe ${feminine ? 'uma' : 'um'} ${config.labelSingular.toLowerCase()} para começar a configurar no Workshop.`
            : 'Escolha um item na lista para visualizar e editar.'
        }
        density="fill"
        actions={
          isEmpty
            ? [
                ...(supportsImport(resourceType)
                  ? [
                      {
                        label: `Importar ${config.labelSingular.toLowerCase()}`,
                        variant: 'secondary' as const,
                        onClick: () => setShowImportDialog(true),
                      },
                    ]
                  : []),
                {
                  label: `Criar ${config.labelSingular.toLowerCase()}`,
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
          onCreated={(agentId) => {
            onResourceCreated(agentId);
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
            toast.showSuccess(resourceType === 'agents' ? describeAgentCopy(copyReport) : 'Agência importada com sucesso.');
          }}
          onClose={() => setShowImportDialog(false)}
        />
      ) : null}
    </div>
  );
}
