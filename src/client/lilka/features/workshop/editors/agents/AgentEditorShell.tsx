import { useMemo } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { AgentDotAgentsBindingsPanel } from '@/client/lilka/features/hooks';
import { useAgentSaveController } from '@/client/lilka/hooks/useDebouncedAgentUpdate';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { isSystemOneAgent } from '@/client/lilka/utils/agent-cognitive-kind';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { isNativeAgentIdentity } from '@/server/shared/types/native-agent-identity';
import { ResourceEditorShell } from '../../ResourceEditorShell';
import { AGENT_SECTIONS } from '../../workshop.types';
import { AgentCapabilitiesSection } from './AgentCapabilitiesSection';
import { AgentIdentitySection } from './AgentIdentitySection';
import { AgentOverviewSection } from './AgentOverviewSection';
import { AgentPromptSection } from './AgentPromptSection';

interface AgentEditorShellProps {
  agentId: string;
  section: string;
  onSectionChange: (section: string) => void;
  projectId: string;
  toast: { showSuccess: (msg: string) => void; showInfo: (msg: string) => void };
}

export function AgentEditorShell({ agentId, section, onSectionChange, projectId, toast: _toast }: AgentEditorShellProps) {
  const agentsQuery = trpc.agentRouter.queryAgentsByProject.useQuery({ projectId }, { staleTime: 30_000 });
  const agent = useMemo(() => (agentsQuery.data ?? []).find((a) => a.id === agentId) as AgentResponse | undefined, [agentsQuery.data, agentId]);

  const saveController = useAgentSaveController(agentId);

  const saveLabel =
    saveController.status === 'saving'
      ? uiText('common.saving')
      : saveController.status === 'dirty'
        ? uiText('console.save.changes.3bbd53')
        : saveController.status === 'error'
          ? uiText('console.try.saving.8df12b')
          : uiText('components.saved.d569ac');

  if (agentsQuery.isLoading && !agent) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--lk-bg-2)' }}>
        <InlineStatus icon="Refresh">{uiText('workshop.loading.agent.405a28')}</InlineStatus>
      </div>
    );
  }

  if (agentsQuery.isError && !agent) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--lk-bg-2)' }}>
        <EmptyState
          icon="X"
          title={uiText('workshop.failed.to.load.agent.c31140')}
          description={agentsQuery.error?.message ?? uiText('components.try.again.7f7abc')}
          tone="error"
          density="fill"
          actions={[{ label: uiText('components.try.again.04fc24'), onClick: () => void agentsQuery.refetch() }]}
        />
      </div>
    );
  }

  if (!agent) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--lk-bg-2)' }}>
        <EmptyState
          icon="Agents"
          title={uiText('console.agent.not.found.3f5bdb')}
          description={uiText('workshop.the.agent.may.have.been.removed.77f334')}
          density="fill"
        />
      </div>
    );
  }

  const systemOne = isSystemOneAgent(agent);
  const visibleSections = AGENT_SECTIONS.filter((item) => !systemOne || item.id !== 'hooks').map((item) =>
    systemOne && item.id === 'prompt' ? { ...item, label: uiText('agents.section.explorationFocus') } : item,
  );
  const normalizedSection = section === 'runtime' ? 'identity' : section;
  const fallbackSection = systemOne && normalizedSection === 'hooks' ? 'identity' : 'overview';
  const validSection = visibleSections.some((s) => s.id === normalizedSection) ? normalizedSection : fallbackSection;

  const isProtected = isNativeAgentIdentity(agent);

  const headerActions = !isProtected ? (
    <Button
      variant="ghost"
      size="sm"
      onClick={saveController.flush}
      disabled={saveController.status !== 'dirty' && saveController.status !== 'error'}
      style={{ height: 28, fontSize: 11 }}
    >
      <Icon name="Check" size="sm" />
      {saveLabel}
    </Button>
  ) : undefined;

  return (
    <ResourceEditorShell
      resourceType="agents"
      resourceName={agent.name}
      resourceDescription={agent.description}
      headerMeta={<AgentHeaderMeta agent={agent} />}
      sections={visibleSections}
      activeSection={validSection}
      onSectionChange={onSectionChange}
      headerActions={headerActions}
      hideBreadcrumb
      hideProjectContext
      readOnly={isProtected}
      readOnlyLabel={uiText('components.protected.native.identity.8d1216')}
    >
      <AgentEditorSection agent={agent} section={validSection} onSectionChange={onSectionChange} projectId={projectId} />
    </ResourceEditorShell>
  );
}

function AgentHeaderMeta({ agent }: { agent: AgentResponse }) {
  const systemOne = isSystemOneAgent(agent);
  const permissions = agent.toolCallPermissions ?? [];
  const skillsCount = new Set(permissions.filter((item) => item.kind === 'skill' && item.skillId).map((item) => item.skillId)).size;
  const toolsCount = new Set(permissions.filter((item) => item.kind === 'tool' && item.toolId).map((item) => item.toolId)).size;
  const mcpsCount = new Set(permissions.filter((item) => item.kind === 'mcp' && item.mcpId).map((item) => item.mcpId)).size;
  const kindLabel =
    agent.type === 'system' ? uiText('components.system.c00416') : agent.acpProvider || agent.type === 'acp_direct' ? 'ACP' : uiText('chat.user.f32c13');
  const modelName = agent.type !== 'acp' && agent.model && typeof agent.model.name === 'string' ? agent.model.name : null;

  const segments = systemOne
    ? [uiText('agents.cognitive.badge.system1'), modelName ?? uiText('agents.system1.inheritedModelLabel'), `${mcpsCount} MCPs`]
    : [kindLabel, modelName, `${skillsCount} skills`, `${toolsCount} tools`, `${mcpsCount} MCPs`].filter((segment): segment is string => Boolean(segment));

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        marginTop: 6,
        fontSize: 11,
        color: 'var(--lk-fg-3)',
        fontFamily: 'var(--lk-ff-mono)',
        flexWrap: 'wrap',
      }}
    >
      {segments.map((segment, index) => (
        <span key={segment} style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          {index > 0 ? (
            <span aria-hidden="true" style={{ opacity: 0.45 }}>
              ·
            </span>
          ) : null}
          <span>{segment}</span>
        </span>
      ))}
    </div>
  );
}

function AgentEditorSection(props: { agent: AgentResponse; section: string; onSectionChange: (s: string) => void; projectId?: string }) {
  if (props.section === 'hooks') {
    return (
      <div style={{ padding: '20px clamp(16px, 4vw, 28px)', maxWidth: 'var(--lk-content-max)', margin: '0 auto', display: 'grid', gap: 20 }}>
        <AgentDotAgentsBindingsPanel projectId={props.projectId ?? null} agentName={props.agent.name} />
      </div>
    );
  }
  return <AgentSectionContent {...props} />;
}

function AgentSectionContent({
  agent,
  section,
  onSectionChange,
  projectId,
}: {
  agent: AgentResponse;
  section: string;
  onSectionChange: (s: string) => void;
  projectId?: string;
}) {
  switch (section) {
    case 'overview':
      return <AgentOverviewSection agent={agent} onNavigate={onSectionChange} />;
    case 'prompt':
      return <AgentPromptSection agent={agent} />;
    case 'identity':
      return <AgentIdentitySection agent={agent} projectId={projectId} />;
    case 'capabilities':
      return <AgentCapabilitiesSection agent={agent} />;
    default:
      return <AgentOverviewSection agent={agent} onNavigate={onSectionChange} />;
  }
}
