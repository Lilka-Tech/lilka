import type { CSSProperties } from 'react';
import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ProjectPickerDialog } from '@/client/lilka/components/molecules/ProjectPickerDialog';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';
import { AGENT_COPY_PREVIEW, describeAgentCopy } from '@/client/lilka/utils/agentPresentation';

const installSuccessCardStyle: CSSProperties = {
  background: 'color-mix(in oklab, var(--lk-accent) 8%, var(--lk-panel))',
  border: '1px solid color-mix(in oklab, var(--lk-accent) 30%, var(--lk-border))',
  borderRadius: 8,
  padding: '12px 14px',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  fontSize: 12,
  color: 'var(--lk-fg-2)',
};

export type CatalogEntityType = 'agent' | 'agency' | 'command' | 'system-behavior';

export interface CatalogItem {
  id: string;
  name: string;
  description: string | null;
  type: CatalogEntityType;
  projectId: string | null;
  projectName: string | null;
  projectEmoji: string | null;
}

function typeLabel(type: CatalogEntityType): string {
  switch (type) {
    case 'agent':
      return 'Agente';
    case 'agency':
      return 'Agência';
    case 'command':
      return 'Comando';
    case 'system-behavior':
      return 'Comportamento do sistema';
  }
}

function typeIcon(type: CatalogEntityType) {
  switch (type) {
    case 'agent':
      return 'Agents' as const;
    case 'agency':
      return 'Agency' as const;
    case 'command':
      return 'Terminal' as const;
    case 'system-behavior':
      return 'Bolt' as const;
  }
}

const detailSectionStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
};

const detailCardStyle: CSSProperties = {
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  padding: 20,
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
};

const detailHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
};

const detailNameStyle: CSSProperties = {
  fontSize: 16,
  fontWeight: 700,
  color: 'var(--lk-fg)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  flex: 1,
  minWidth: 0,
};

const detailDescStyle: CSSProperties = {
  fontSize: 13,
  color: 'var(--lk-fg-3)',
  lineHeight: 1.5,
};

const detailMetaStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  fontSize: 12,
  color: 'var(--lk-fg-3)',
};

const detailMetaRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
};

const actionsRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flexWrap: 'wrap',
  paddingTop: 4,
};

export interface IntelligenceDetailPanelProps {
  item: CatalogItem;
}

export function IntelligenceDetailPanel({ item }: IntelligenceDetailPanelProps) {
  const navigate = useNavigate();
  const utils = trpc.useUtils();
  const [copyTarget, setCopyTarget] = useState<{ itemId: string; type: CatalogEntityType; sourceProjectId?: string } | null>(null);
  const [copyPending, setCopyPending] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [lastInstalledProject, setLastInstalledProject] = useState<{ id: string; type: CatalogEntityType; resourceId: string } | null>(null);

  const copyAgentMutation = trpc.agentRouter.copyAgentToProject.useMutation();
  const copyAgencyMutation = trpc.agencyRouter.copyAgencyToProject.useMutation();
  const copyCommandMutation = trpc.commandRouter.copyCommandToProject.useMutation();

  const handleOpenInProject = useCallback(() => {
    if (!item.projectId || item.type === 'system-behavior') return;
    const typeSegment = item.type === 'agent' ? 'agents' : item.type === 'agency' ? 'agencies' : 'commands';
    navigate(`/projects/${item.projectId}/harness/workshop/${typeSegment}/${item.id}/${item.type === 'agent' ? 'identity' : 'overview'}`);
  }, [item, navigate]);

  const handleInstallToProject = useCallback(() => {
    setCopyTarget({ itemId: item.id, type: item.type, sourceProjectId: item.projectId ?? undefined });
    setStatusMessage(null);
    setLastInstalledProject(null);
  }, [item]);

  const handleInstallConfirm = useCallback(
    async (targetProjectId: string) => {
      if (!copyTarget) return;
      setCopyPending(true);
      try {
        if (copyTarget.type === 'system-behavior') return;
        let resourceId: string | null = null;
        if (copyTarget.type === 'agent') {
          const copied = await copyAgentMutation.mutateAsync({ agentId: copyTarget.itemId, targetProjectId });
          resourceId = typeof copied.id === 'string' ? copied.id : null;
          void utils.agentRouter.queryAgents.invalidate();
          void utils.agentRouter.queryAgentsByProject.invalidate({ projectId: targetProjectId });
          setStatusMessage({ tone: 'success', text: describeAgentCopy(copied.copyReport) });
        } else if (copyTarget.type === 'agency') {
          const copied = await copyAgencyMutation.mutateAsync({ agencyId: copyTarget.itemId, targetProjectId });
          resourceId = typeof copied.id === 'string' ? copied.id : null;
          void utils.agencyRouter.queryAgencies.invalidate();
        } else if (copyTarget.type === 'command') {
          if (!copyTarget.sourceProjectId) return;
          const copied = await copyCommandMutation.mutateAsync({
            commandId: copyTarget.itemId,
            sourceProjectId: copyTarget.sourceProjectId,
            targetProjectId,
          });
          resourceId = typeof copied.id === 'string' ? copied.id : null;
          void utils.commandRouter.queryCommands.invalidate({ projectId: targetProjectId });
        }
        void utils.projectRouter.queryProjects.invalidate();
        if (copyTarget.type !== 'agent') {
          setStatusMessage({ tone: 'success', text: `${typeLabel(copyTarget.type)} instalado no projeto com sucesso.` });
        }
        if (!resourceId) throw new Error('A cópia não retornou um identificador para abrir o recurso.');
        setLastInstalledProject({ id: targetProjectId, type: copyTarget.type, resourceId });
        setCopyTarget(null);
      } catch (err) {
        setStatusMessage({ tone: 'error', text: err instanceof Error ? err.message : 'Erro ao instalar no projeto.' });
      } finally {
        setCopyPending(false);
      }
    },
    [copyTarget, copyAgentMutation, copyAgencyMutation, copyCommandMutation, utils],
  );

  const handleOpenInstalledInWorkshop = useCallback(() => {
    if (!lastInstalledProject) return;
    const typeSegment = lastInstalledProject.type === 'agent' ? 'agents' : lastInstalledProject.type === 'agency' ? 'agencies' : 'commands';
    navigate(
      `/projects/${lastInstalledProject.id}/harness/workshop/${typeSegment}/${lastInstalledProject.resourceId}/${lastInstalledProject.type === 'agent' ? 'identity' : 'overview'}`,
    );
  }, [lastInstalledProject, navigate]);

  return (
    <div style={detailSectionStyle}>
      {statusMessage && (
        <InlineStatus tone={statusMessage.tone} compact>
          {statusMessage.text}
        </InlineStatus>
      )}

      <div style={detailCardStyle}>
        <div style={detailHeaderStyle}>
          <Icon name={typeIcon(item.type)} size="md" style={{ color: 'var(--lk-fg-2)' }} />
          <div style={detailNameStyle}>{item.name}</div>
          <Chip style={{ fontSize: 10, height: 20 }}>{typeLabel(item.type)}</Chip>
        </div>

        {item.description && <div style={detailDescStyle}>{item.description}</div>}

        <div style={detailMetaStyle}>
          <div style={detailMetaRowStyle}>
            <Icon name="FolderOpen" size="sm" style={{ color: 'var(--lk-fg-3)' }} />
            <span>
              {item.projectName ? (
                <>
                  {item.projectEmoji || '📁'} {item.projectName}
                </>
              ) : (
                'Global · sem projeto'
              )}
            </span>
          </div>
        </div>

        <div style={actionsRowStyle}>
          {item.projectId && item.type !== 'system-behavior' && (
            <Button size="sm" variant="default" onClick={handleOpenInProject}>
              <Icon name="Arrow" size="sm" />
              Abrir no projeto
            </Button>
          )}
          <Button size="sm" variant="primary" onClick={handleInstallToProject} disabled={item.type === 'system-behavior'}>
            <Icon name="Download" size="sm" />
            Instalar no projeto
          </Button>
        </div>
      </div>

      {lastInstalledProject && (
        <div style={installSuccessCardStyle}>
          <Icon name="Check" size="sm" style={{ color: 'var(--lk-accent)', flexShrink: 0 }} />
          <span style={{ flex: 1 }}>Instalado com sucesso. Agora é uma instância independente do projeto.</span>
          <Button size="sm" variant="ghost" onClick={handleOpenInstalledInWorkshop} style={{ flexShrink: 0 }}>
            Abrir no Workshop →
          </Button>
        </div>
      )}

      {copyTarget && (
        <ProjectPickerDialog
          title="Instalar no projeto"
          description={
            copyTarget.type === 'agent'
              ? AGENT_COPY_PREVIEW
              : `Selecione o projeto de destino para instalar este ${typeLabel(copyTarget.type)}. Uma cópia independente será criada no projeto selecionado.`
          }
          onSelect={handleInstallConfirm}
          onClose={() => setCopyTarget(null)}
          isPending={copyPending}
        />
      )}
    </div>
  );
}
