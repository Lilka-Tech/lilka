import type { CSSProperties } from 'react';
import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ProjectPickerDialog } from '@/client/lilka/components/molecules/ProjectPickerDialog';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';

type CatalogEntityType = 'agent' | 'agency' | 'command';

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
  const [copyTarget, setCopyTarget] = useState<{ itemId: string; type: CatalogEntityType; sourceProjectId?: string } | null>(null);
  const [copyPending, setCopyPending] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const copyAgentMutation = trpc.agentRouter.copyAgentToProject.useMutation();
  const copyAgencyMutation = trpc.agencyRouter.copyAgencyToProject.useMutation();
  const copyCommandMutation = trpc.commandRouter.copyCommandToProject.useMutation();

  const handleOpenInProject = useCallback(() => {
    if (!item.projectId) return;
    const typeSegment = item.type === 'agent' ? 'agents' : item.type === 'agency' ? 'agencies' : 'commands';
    navigate(`/projects/${item.projectId}/harness/workshop/${typeSegment}/${item.id}/overview`);
  }, [item, navigate]);

  const handleCopyToProject = useCallback(() => {
    setCopyTarget({ itemId: item.id, type: item.type, sourceProjectId: item.projectId ?? undefined });
    setStatusMessage(null);
  }, [item]);

  const handleCopyConfirm = useCallback(
    async (targetProjectId: string) => {
      if (!copyTarget) return;
      setCopyPending(true);
      try {
        if (copyTarget.type === 'agent') {
          await copyAgentMutation.mutateAsync({ agentId: copyTarget.itemId, targetProjectId });
        } else if (copyTarget.type === 'agency') {
          await copyAgencyMutation.mutateAsync({ agencyId: copyTarget.itemId, targetProjectId });
        } else if (copyTarget.type === 'command') {
          if (!copyTarget.sourceProjectId) return;
          await copyCommandMutation.mutateAsync({
            commandId: copyTarget.itemId,
            sourceProjectId: copyTarget.sourceProjectId,
            targetProjectId,
          });
        }
        setStatusMessage({ tone: 'success', text: `${typeLabel(copyTarget.type)} copiado para o projeto com sucesso.` });
        setCopyTarget(null);
      } catch (err) {
        setStatusMessage({ tone: 'error', text: err instanceof Error ? err.message : 'Erro ao copiar para o projeto.' });
      } finally {
        setCopyPending(false);
      }
    },
    [copyTarget, copyAgentMutation, copyAgencyMutation, copyCommandMutation],
  );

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
                'Sem projeto vinculado'
              )}
            </span>
          </div>
          <div style={detailMetaRowStyle}>
            <Icon name="Web" size="sm" style={{ color: 'var(--lk-fg-3)' }} />
            <span>Não publicado</span>
          </div>
        </div>

        <div style={actionsRowStyle}>
          {item.projectId && (
            <Button size="sm" variant="default" onClick={handleOpenInProject}>
              <Icon name="Arrow" size="sm" />
              Abrir no projeto
            </Button>
          )}
          <Button size="sm" variant="default" onClick={handleCopyToProject}>
            <Icon name="Copy" size="sm" />
            Copiar para projeto
          </Button>
          <Button size="sm" variant="ghost" disabled>
            <Icon name="Download" size="sm" />
            Exportar
          </Button>
          <Button size="sm" variant="ghost" disabled>
            <Icon name="Market" size="sm" />
            Publicar
          </Button>
        </div>
      </div>

      {copyTarget && (
        <ProjectPickerDialog
          title="Copiar para projeto"
          description={`Selecione o projeto de destino para copiar este ${typeLabel(copyTarget.type)}.`}
          onSelect={handleCopyConfirm}
          onClose={() => setCopyTarget(null)}
          isPending={copyPending}
        />
      )}
    </div>
  );
}
