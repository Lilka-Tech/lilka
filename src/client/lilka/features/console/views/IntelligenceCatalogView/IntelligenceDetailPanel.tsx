import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ProjectPickerDialog } from '@/client/lilka/components/molecules/ProjectPickerDialog';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import type { ConsoleScopeTier, ConsoleToolOrigin } from '@/client/lilka/features/console/hooks/useConsoleIntelligenceInventory';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { AGENT_COPY_PREVIEW, describeAgentCopy } from '@/client/lilka/utils/agentPresentation';
import styles from './IntelligenceDetailPanel.module.css';

export type CatalogEntityType = 'agent' | 'agency' | 'command' | 'custom-tool' | 'skill';

export interface CatalogItem {
  id: string;
  name: string;
  description: string | null;
  type: CatalogEntityType;
  agentType?: string;
  projectId: string | null;
  projectName: string | null;
  projectEmoji: string | null;
  editable?: boolean;
  sourceType?: string;
  fileCount?: number;
  toolOrigin?: ConsoleToolOrigin;
  toolScope?: ConsoleScopeTier;
  relativePath?: string | null;
  skillId?: string | null;
  skillName?: string | null;
  packSlug?: string | null;
  openRef?: string | null;
}

function typeLabel(type: CatalogEntityType, toolOrigin?: ConsoleToolOrigin): string {
  switch (type) {
    case 'agent':
      return uiText('components.agent.354b2d');
    case 'agency':
      return uiText('console.nav.lines');
    case 'command':
      return uiText('components.command.b03980');
    case 'custom-tool':
      if (toolOrigin === 'skill-yaml') return uiText('console.tools.origin.skillYaml');
      if (toolOrigin === 'dotagents') return uiText('console.tools.origin.dotagents');
      return uiText('components.custom.tool.5f4a1e');
    case 'skill':
      return 'Skill';
  }
}

function typeIcon(type: CatalogEntityType, toolOrigin?: ConsoleToolOrigin) {
  switch (type) {
    case 'agent':
      return 'Agents' as const;
    case 'agency':
      return 'Agency' as const;
    case 'command':
      return 'Terminal' as const;
    case 'custom-tool':
      if (toolOrigin === 'skill-yaml') return 'Sparkles' as const;
      if (toolOrigin === 'dotagents') return 'Tool' as const;
      return 'Bolt' as const;
    case 'skill':
      return 'Sparkles' as const;
  }
}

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
  const copyAgencyMutation = trpc.lineRouter.copyLineToProject.useMutation();
  const copyCommandMutation = trpc.commandRouter.copyCommandToProject.useMutation();
  const cloneSkillMutation = trpc.skillRouter.cloneSkillToProject.useMutation();

  const handleOpenInProject = useCallback(() => {
    if (!item.projectId) return;
    if (item.type === 'skill') {
      navigate(`/projects/${item.projectId}/harness/resources/skills?skill=${encodeURIComponent(item.id)}`);
      return;
    }
    if (item.type === 'custom-tool' && item.toolOrigin === 'skill-yaml') {
      const query = item.skillId ? `?skill=${encodeURIComponent(item.skillId)}` : '';
      navigate(`/projects/${item.projectId}/harness/resources/skills${query}`);
      return;
    }
    const resourceId = item.openRef ?? item.id;
    const typeSegment = item.type === 'agent' ? 'agents' : item.type === 'agency' ? 'agencies' : item.type === 'custom-tool' ? 'tools' : 'commands';
    navigate(
      `/projects/${item.projectId}/harness/resources/${typeSegment}/${encodeURIComponent(resourceId)}/${item.type === 'agent' ? 'identity' : 'overview'}`,
    );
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
          void utils.lineRouter.queryLines.invalidate();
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
      `/projects/${lastInstalledProject.id}/harness/resources/${typeSegment}/${encodeURIComponent(lastInstalledProject.resourceId)}/${lastInstalledProject.type === 'agent' ? 'identity' : 'overview'}`,
    );
  }, [lastInstalledProject, navigate]);

  return (
    <div className={styles.section}>
      {statusMessage && (
        <InlineStatus tone={statusMessage.tone} compact>
          {statusMessage.text}
        </InlineStatus>
      )}

      <div className={styles.card}>
        <div className={styles.header}>
          <Icon name={typeIcon(item.type, item.toolOrigin)} size="md" className={styles.typeIcon} />
          <div className={styles.name}>{item.name}</div>
          <Chip className={styles.typeChip}>{typeLabel(item.type, item.toolOrigin)}</Chip>
        </div>

        {item.description && <div className={styles.description}>{item.description}</div>}

        <div className={styles.meta}>
          <div className={styles.metaRow}>
            <Icon name="FolderOpen" size="sm" className={styles.metaIcon} />
            <span>{item.projectName || uiText('console.global.no.project.dad8bf')}</span>
          </div>
          {item.relativePath && (
            <div className={styles.metaRow}>
              <Icon name="File" size="sm" className={styles.metaIcon} />
              <span className="lk-mono">{item.relativePath}</span>
            </div>
          )}
          {item.type === 'skill' && (
            <div className={styles.metaRow}>
              <Icon name="File" size="sm" className={styles.metaIcon} />
              <span>
                {item.fileCount ?? 0} {uiText('ui.files.3754d6')}
                {item.sourceType ?? 'local'} · {item.editable ? 'editable' : 'read-only'}
              </span>
            </div>
          )}
        </div>

        <div className={styles.actionsRow}>
          {item.projectId && (
            <Button size="sm" variant="default" onClick={handleOpenInProject}>
              <Icon name="Arrow" size="sm" />

              {uiText('console.open.in.project.c56e97')}
            </Button>
          )}
          {item.type !== 'custom-tool' && !(item.type === 'agent' && (item.agentType === 'acp_direct' || item.agentType === 'system')) && (
            <Button size="sm" variant="primary" onClick={handleInstallToProject}>
              <Icon name="Download" size="sm" />

              {uiText('console.install.in.project.8c8001')}
            </Button>
          )}
        </div>
      </div>

      {lastInstalledProject && (
        <div className={styles.installSuccessCard}>
          <Icon name="Check" size="sm" className={styles.installSuccessIcon} />
          <span className={styles.installSuccessText}>{uiText('console.installed.successfully.this.is.now.an.independent.project.instance.9e8971')}</span>
          <Button size="sm" variant="ghost" onClick={handleOpenInstalledInWorkshop} className={styles.installSuccessAction}>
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
