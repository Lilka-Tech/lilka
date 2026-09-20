import type { CSSProperties } from 'react';
import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ProjectPickerDialog } from '@/client/lilka/components/molecules/ProjectPickerDialog';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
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

export type CatalogEntityType = 'agent' | 'agency' | 'command' | 'custom-tool' | 'skill';

export interface CatalogItem {
  id: string;
  name: string;
  description: string | null;
  type: CatalogEntityType;
  projectId: string | null;
  projectName: string | null;
  projectEmoji: string | null;
  editable?: boolean;
  sourceType?: string;
  fileCount?: number;
}

function typeLabel(type: CatalogEntityType): string {
  switch (type) {
    case 'agent':
      return uiText('components.agent.354b2d');
    case 'agency':
      return uiText('components.agency.0a20ba');
    case 'command':
      return uiText('components.command.b03980');
    case 'custom-tool':
      return uiText('components.custom.tool.5f4a1e');
    case 'skill':
      return 'Skill';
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
    case 'custom-tool':
      return 'Bolt' as const;
    case 'skill':
      return 'Sparkles' as const;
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
  const [copyTarget, setCopyTarget] = useState<{
    itemId: string;
    type: CatalogEntityType;
    sourceProjectId?: string;
  } | null>(null);
  const [copyPending, setCopyPending] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);
  const [lastInstalledProject, setLastInstalledProject] = useState<{
    id: string;
    type: CatalogEntityType;
    resourceId: string;
  } | null>(null);

  const copyAgentMutation = trpc.agentRouter.copyAgentToProject.useMutation();
  const copyAgencyMutation = trpc.agencyRouter.copyAgencyToProject.useMutation();
  const copyCommandMutation = trpc.commandRouter.copyCommandToProject.useMutation();
  const cloneSkillMutation = trpc.skillRouter.cloneSkillToProject.useMutation();

  const handleOpenInProject = useCallback(() => {
    if (!item.projectId) return;
    if (item.type === 'skill') {
      navigate(`/projects/${item.projectId}/harness/resources/skills?skill=${encodeURIComponent(item.id)}`);
      return;
    }
    const typeSegment = item.type === 'agent' ? 'agents' : item.type === 'agency' ? 'agencies' : item.type === 'custom-tool' ? 'tools' : 'commands';
    navigate(`/projects/${item.projectId}/harness/workshop/${typeSegment}/${encodeURIComponent(item.id)}/${item.type === 'agent' ? 'identity' : 'overview'}`);
  }, [item, navigate]);

  const handleInstallToProject = useCallback(() => {
    setCopyTarget({
      itemId: item.id,
      type: item.type,
      sourceProjectId: item.projectId ?? undefined,
    });
    setStatusMessage(null);
    setLastInstalledProject(null);
  }, [item]);

  const handleInstallConfirm = useCallback(
    async (targetProjectId: string) => {
      if (!copyTarget) return;
      setCopyPending(true);
      try {
        if (copyTarget.type === 'custom-tool') return;
        let resourceId: string | null = null;
        if (copyTarget.type === 'agent') {
          const copied = await copyAgentMutation.mutateAsync({
            agentId: copyTarget.itemId,
            targetProjectId,
          });
          resourceId = typeof copied.id === 'string' ? copied.id : null;
          void utils.agentRouter.queryAgents.invalidate();
          void utils.agentRouter.queryAgentsByProject.invalidate({
            projectId: targetProjectId,
          });
          setStatusMessage({
            tone: 'success',
            text: describeAgentCopy(copied.copyReport),
          });
        } else if (copyTarget.type === 'agency') {
          const copied = await copyAgencyMutation.mutateAsync({
            agencyId: copyTarget.itemId,
            targetProjectId,
          });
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
          void utils.commandRouter.queryCommands.invalidate({
            projectId: targetProjectId,
          });
        } else if (copyTarget.type === 'skill') {
          const copied = await cloneSkillMutation.mutateAsync({ sourceSkillId: copyTarget.itemId, targetProjectId });
          resourceId = copied.id;
          void utils.skillRouter.querySkills.invalidate();
        }
        void utils.projectRouter.queryProjects.invalidate();
        if (copyTarget.type !== 'agent') {
          setStatusMessage({
            tone: 'success',
            text: uiText('console.successfully.installed.in.the.project.95c407', { value0: typeLabel(copyTarget.type) }),
          });
        }
        if (!resourceId) throw new Error(uiText('console.the.copy.did.not.return.an.identifier.to.open.2f721d'));
        setLastInstalledProject({
          id: targetProjectId,
          type: copyTarget.type,
          resourceId,
        });
        setCopyTarget(null);
      } catch (err) {
        setStatusMessage({
          tone: 'error',
          text: err instanceof Error ? err.message : uiText('console.could.not.install.in.the.project.8f4b4b'),
        });
      } finally {
        setCopyPending(false);
      }
    },
    [copyTarget, copyAgentMutation, copyAgencyMutation, copyCommandMutation, cloneSkillMutation, utils],
  );

  const handleOpenInstalledInWorkshop = useCallback(() => {
    if (!lastInstalledProject) return;
    if (lastInstalledProject.type === 'skill') {
      navigate(`/projects/${lastInstalledProject.id}/harness/resources/skills?skill=${encodeURIComponent(lastInstalledProject.resourceId)}`);
      return;
    }
    const typeSegment = lastInstalledProject.type === 'agent' ? 'agents' : lastInstalledProject.type === 'agency' ? 'agencies' : 'commands';
    navigate(
      `/projects/${lastInstalledProject.id}/harness/workshop/${typeSegment}/${encodeURIComponent(lastInstalledProject.resourceId)}/${lastInstalledProject.type === 'agent' ? 'identity' : 'overview'}`,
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
            <span>{item.projectName || uiText('console.global.no.project.dad8bf')}</span>
          </div>
          {item.type === 'skill' && (
            <div style={detailMetaRowStyle}>
              <Icon name="File" size="sm" style={{ color: 'var(--lk-fg-3)' }} />
              <span>
                {item.fileCount ?? 0} {uiText('ui.files.3754d6')}
                {item.sourceType ?? 'local'} · {item.editable ? 'editable' : 'read-only'}
              </span>
            </div>
          )}
        </div>

        <div style={actionsRowStyle}>
          {item.projectId && (
            <Button size="sm" variant="default" onClick={handleOpenInProject}>
              <Icon name="Arrow" size="sm" />

              {uiText('console.open.in.project.c56e97')}
            </Button>
          )}
          {item.type !== 'custom-tool' && (
            <Button size="sm" variant="primary" onClick={handleInstallToProject}>
              <Icon name="Download" size="sm" />

              {uiText('console.install.in.project.8c8001')}
            </Button>
          )}
        </div>
      </div>

      {lastInstalledProject && (
        <div style={installSuccessCardStyle}>
          <Icon name="Check" size="sm" style={{ color: 'var(--lk-accent)', flexShrink: 0 }} />
          <span style={{ flex: 1 }}>{uiText('console.installed.successfully.this.is.now.an.independent.project.instance.9e8971')}</span>
          <Button size="sm" variant="ghost" onClick={handleOpenInstalledInWorkshop} style={{ flexShrink: 0 }}>
            {uiText('console.open.in.workshop.dbc352')}
          </Button>
        </div>
      )}

      {copyTarget && (
        <ProjectPickerDialog
          title={uiText('console.install.in.project.8c8001')}
          description={
            copyTarget.type === 'agent'
              ? AGENT_COPY_PREVIEW
              : uiText('console.select.the.destination.project.to.install.this.an.e4f801', { value0: typeLabel(copyTarget.type) })
          }
          onSelect={handleInstallConfirm}
          onClose={() => setCopyTarget(null)}
          isPending={copyPending}
        />
      )}
    </div>
  );
}
