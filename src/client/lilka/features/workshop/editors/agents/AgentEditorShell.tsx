import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useAgentSaveController } from '@/client/lilka/hooks/useDebouncedAgentUpdate';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { isNativeAgentIdentity } from '@/server/shared/types/native-agent-identity';
import { ResourceEditorShell } from '../../ResourceEditorShell';
import { AGENT_SECTIONS, type SaveStatus } from '../../workshop.types';
import { AgentCapabilitiesSection } from './AgentCapabilitiesSection';
import { AgentExecutionsSection } from './AgentExecutionsSection';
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
  const navigate = useNavigate();
  const agentsQuery = trpc.agentRouter.queryAgentsByProject.useQuery({ projectId }, { staleTime: 30_000 });
  const agent = useMemo(() => (agentsQuery.data ?? []).find((a) => a.id === agentId) as AgentResponse | undefined, [agentsQuery.data, agentId]);

  const saveController = useAgentSaveController(agentId);

  const saveStatus: SaveStatus =
    saveController.status === 'saving' ? 'saving' : saveController.status === 'dirty' ? 'dirty' : saveController.status === 'error' ? 'error' : 'saved';

  if (agentsQuery.isLoading && !agent) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--lk-bg-2)' }}>
        <InlineStatus icon="Refresh">Carregando agente...</InlineStatus>
      </div>
    );
  }

  if (agentsQuery.isError && !agent) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--lk-bg-2)' }}>
        <EmptyState
          icon="X"
          title="Erro ao carregar agente"
          description={agentsQuery.error?.message ?? 'Tente novamente.'}
          tone="error"
          density="fill"
          actions={[{ label: 'Tentar novamente', onClick: () => void agentsQuery.refetch() }]}
        />
      </div>
    );
  }

  if (!agent) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--lk-bg-2)' }}>
        <EmptyState icon="Agents" title="Agente não encontrado" description="O agente pode ter sido removido." density="fill" />
      </div>
    );
  }

  // Validate section
  const validSection = AGENT_SECTIONS.some((s) => s.id === section) ? section : 'overview';

  const isProtected = isNativeAgentIdentity(agent);

  const headerActions = (
    <>
      {!isProtected && (
        <Button
          variant="default"
          size="sm"
          disabled={saveController.status === 'dirty' || saveController.status === 'saving' || saveController.status === 'error'}
          title={saveStatus === 'saved' ? 'Abrir uma nova conversa com este agente no projeto' : 'Salve as alterações antes de conversar'}
          onClick={() => navigate(`/projects/${projectId}/work?agent=${encodeURIComponent(agentId)}`)}
        >
          Conversar
        </Button>
      )}
      <Button
        variant="ghost"
        size="sm"
        onClick={saveController.flush}
        disabled={saveController.status !== 'dirty' && saveController.status !== 'error'}
        style={{ height: 28, fontSize: 11 }}
      >
        <Icon name="Check" size="sm" />
        Salvar
      </Button>
    </>
  );

  return (
    <ResourceEditorShell
      resourceType="agents"
      resourceName={agent.name}
      resourceDescription={agent.description}
      resourceEmoji={agent.emoji}
      sections={AGENT_SECTIONS}
      activeSection={validSection}
      onSectionChange={onSectionChange}
      saveStatus={saveStatus}
      headerActions={headerActions}
      readOnly={isProtected}
      readOnlyLabel="Identidade nativa protegida"
    >
      <AgentSectionContent agent={agent} section={validSection} onSectionChange={onSectionChange} projectId={projectId} />
    </ResourceEditorShell>
  );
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
    case 'capabilities':
      return <AgentCapabilitiesSection agent={agent} />;
    case 'executions':
      return <AgentExecutionsSection agent={agent} projectId={projectId} />;
    default:
      return <AgentOverviewSection agent={agent} onNavigate={onSectionChange} />;
  }
}
