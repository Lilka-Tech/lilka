import type { CSSProperties } from 'react';
import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EntityIdentityBadge } from '@/client/lilka/components/molecules/EntityIdentityBadge';
import { Stat } from '@/client/lilka/components/molecules/Stat';
import { TopBar, type TopBarTabDef } from '@/client/lilka/components/molecules/TopBar';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useAgentSaveController } from '@/client/lilka/hooks/useDebouncedAgentUpdate';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { buildAgentDuplicateInput } from './agentDuplicate.helpers';
import { ConfigTab } from './tabs/ConfigTab';
import { RunsTab } from './tabs/RunsTab';
import { SkillsTab } from './tabs/SkillsTab';

type TabId = 'config' | 'skills' | 'runs';

export interface AgentConfigViewProps {
  agent: AgentResponse;
  onSelectAgent?: (agentId: string) => void;
  onOpenSkills?: () => void;
  onRequestDelete?: (agent: AgentResponse) => void;
  isDeleting?: boolean;
}

const TABS: TopBarTabDef[] = [
  { id: 'config', label: 'Configuração', icon: 'Settings' },
  { id: 'skills', label: 'Capacidades', icon: 'Tool' },
  { id: 'runs', label: 'Execuções', icon: 'List' },
];

const LILKA_ASSISTANT_NAMES = new Set(['Assistente Geral', 'Orch']);

function getAgentRoleLabel(agent: AgentResponse): string {
  if (agent.type === 'system') return 'sistema';
  if (agent.type === 'acp') return 'ACP';
  if (LILKA_ASSISTANT_NAMES.has(agent.name)) return 'Lilka';
  return 'usuário';
}

function isProtectedAgent(agent: AgentResponse): boolean {
  return agent.type === 'system' || LILKA_ASSISTANT_NAMES.has(agent.name);
}

const titleStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  minWidth: 0,
};

const titleTextStyle: CSSProperties = {
  flex: '1 1 220px',
  minWidth: 0,
  overflow: 'hidden',
};

const titleNameRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  minWidth: 0,
};

const titleNameStyle: CSSProperties = {
  fontSize: 16,
  fontWeight: 650,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minWidth: 0,
  maxWidth: '100%',
};

const titleDescriptionStyle: CSSProperties = {
  fontSize: 12,
  color: 'var(--lk-fg-3)',
  marginTop: 2,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minWidth: 0,
};

const topBarRightStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  gap: 10,
  flexWrap: 'wrap',
  minWidth: 0,
};

const headerStatsStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  fontFamily: 'var(--lk-ff-mono)',
  flexWrap: 'wrap',
  minWidth: 0,
  justifyContent: 'flex-end',
};

const actionGroupStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  flexWrap: 'wrap',
  justifyContent: 'flex-end',
};

/**
 * AgentConfigView — header (avatar, name, stats) + administrative tabs.
 * Mirrors mock `AgentConfigView` (agent-config.jsx:3-69).
 */
export function AgentConfigView({ agent, onSelectAgent, onOpenSkills, onRequestDelete, isDeleting = false }: AgentConfigViewProps) {
  const [tab, setTab] = useState<TabId>('config');
  const saveController = useAgentSaveController(agent.id);
  const utils = trpc.useUtils();
  const duplicateAgent = trpc.agentRouter.createAgent.useMutation({
    onSuccess: (created) => {
      void utils.agentRouter.queryAgents.invalidate();
      if (created?.id) onSelectAgent?.(created.id);
    },
  });
  const saveLabel = saveController.status === 'saving' ? 'Salvando...' : saveController.status === 'saved' ? 'Salvo' : 'Salvar alterações';
  const protectedAgent = isProtectedAgent(agent);
  const isAcpAgent = agent.type === 'acp' || Boolean(agent.acpCommand);
  const tabs = isAcpAgent ? TABS.filter((item) => item.id !== 'skills') : TABS;

  useEffect(() => {
    if (isAcpAgent && tab === 'skills') setTab('config');
  }, [isAcpAgent, tab]);

  const handleDuplicate = () => {
    duplicateAgent.mutate(buildAgentDuplicateInput(agent));
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, minWidth: 0, overflow: 'hidden' }}>
      <TopBar
        ariaLabel="Configuração do agente"
        title={
          <div style={titleStyle}>
            <EntityIdentityBadge kind="agent" name={agent.name} emoji={agent.emoji} size="lg" />
            <div style={titleTextStyle}>
              <div style={titleNameRowStyle}>
                <div style={titleNameStyle}>{agent.name}</div>
                <Chip>{getAgentRoleLabel(agent)}</Chip>
              </div>
              <div style={titleDescriptionStyle}>{agent.description || 'Sem descrição configurada.'}</div>
            </div>
          </div>
        }
        tabs={tabs}
        activeTab={tab}
        onTabChange={(id) => setTab(id as TabId)}
        right={
          <div style={topBarRightStyle}>
            <div style={headerStatsStyle}>
              <Stat label="skills" value={(agent as unknown as { skills?: unknown[] }).skills?.length ?? 0} />
              <Stat label="ferramentas" value={(agent.toolCallPermissions ?? []).length} />
              <Stat label="modelo" value={(agent.model?.name as string) ?? 'Sem modelo'} />
            </div>
            <div style={actionGroupStyle}>
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Icon name="Check" size="sm" />}
                disabled={saveController.status === 'saving'}
                title={saveController.error ?? 'Salva as alterações pendentes deste agente'}
                onClick={saveController.flush}
              >
                {saveLabel}
              </Button>
              <Button
                size="sm"
                leftIcon={<Icon name="Copy" size="sm" />}
                disabled={duplicateAgent.isPending || protectedAgent}
                title={
                  protectedAgent
                    ? 'Built-ins e agentes de sistema não são duplicados por este fluxo.'
                    : (duplicateAgent.error?.message ?? 'Cria uma cópia editável deste agente')
                }
                onClick={handleDuplicate}
              >
                {duplicateAgent.isPending ? 'Duplicando...' : 'Duplicar'}
              </Button>
              <Button
                size="sm"
                leftIcon={<Icon name="Trash" size="sm" />}
                disabled={isDeleting || !onRequestDelete || protectedAgent}
                title={protectedAgent ? 'Built-ins e agentes de sistema não podem ser excluídos pela tela comum.' : 'Excluir agente'}
                onClick={() => onRequestDelete?.(agent)}
              >
                {isDeleting ? 'Excluindo...' : 'Excluir'}
              </Button>
            </div>
          </div>
        }
      />
      {(saveController.error || duplicateAgent.error?.message) && (
        <InlineStatus tone="error" compact style={{ margin: '10px 22px 0' }}>
          {saveController.error ?? duplicateAgent.error?.message}
        </InlineStatus>
      )}

      <div style={{ flex: 1, minWidth: 0, overflow: 'hidden', background: 'var(--lk-bg-2)' }} role="tabpanel">
        {tab === 'config' && <ConfigTab agent={agent} />}
        {tab === 'skills' && !isAcpAgent && <SkillsTab agent={agent} onOpenSkills={onOpenSkills} />}
        {tab === 'runs' && <RunsTab agent={agent} />}
      </div>
    </div>
  );
}
