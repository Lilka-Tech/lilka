import { useMemo } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { ScopedHookConfiguration } from '@/client/lilka/features/hooks';
import { useAgentSaveController } from '@/client/lilka/hooks/useDebouncedAgentUpdate';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { isNativeAgentIdentity } from '@/server/shared/types/native-agent-identity';
import { ResourceEditorShell } from '../../ResourceEditorShell';
import { AGENT_SECTIONS } from '../../workshop.types';
import { AgentCapabilitiesSection } from './AgentCapabilitiesSection';
import { AgentExecutionsSection } from './AgentExecutionsSection';
import { AgentIdentitySection } from './AgentIdentitySection';
import { AgentOverviewSection } from './AgentOverviewSection';
import { AgentPromptSection } from './AgentPromptSection';
import { AgentRuntimeSection } from './AgentRuntimeSection';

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

  // Validate section
  const validSection = AGENT_SECTIONS.some((s) => s.id === section) ? section : 'overview';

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
      sections={AGENT_SECTIONS}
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

function AgentEditorSection(props: { agent: AgentResponse; section: string; onSectionChange: (s: string) => void; projectId?: string }) {
  if (props.section === 'hooks') {
    return (
      <div style={{ padding: '20px clamp(16px, 4vw, 28px)', maxWidth: 920, margin: '0 auto' }}>
        <ScopedHookConfiguration owner={{ type: 'agent', id: props.agent.id }} inheritedScopes={props.projectId ? ['user', 'project'] : ['user']} />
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
      return <AgentIdentitySection agent={agent} />;
    case 'runtime':
      return projectId ? <AgentRuntimeSection agent={agent} projectId={projectId} /> : null;
    case 'capabilities':
      return <AgentCapabilitiesSection agent={agent} />;
    case 'executions':
      return <AgentExecutionsSection agent={agent} projectId={projectId} />;
    default:
      return <AgentOverviewSection agent={agent} onNavigate={onSectionChange} />;
  }
}
