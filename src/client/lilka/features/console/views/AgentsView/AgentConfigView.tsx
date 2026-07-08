import type { CSSProperties } from 'react';
import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EntityIdentityBadge } from '@/client/lilka/components/molecules/EntityIdentityBadge';
import { Stat } from '@/client/lilka/components/molecules/Stat';
import { TopBar, type TopBarTabDef } from '@/client/lilka/components/molecules/TopBar';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { getAgentExecutionLabel, getAgentRoleLabel, isAcpAgent, isMissingLlmModel } from '@/client/lilka/features/agents/agentPresentation';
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
  const canSave = saveController.status === 'dirty' || saveController.status === 'error';
  const saveLabel =
    saveController.status === 'saving'
      ? 'Salvando...'
      : saveController.status === 'dirty'
        ? 'Salvar alterações'
        : saveController.status === 'error'
          ? 'Tentar salvar'
          : 'Salvo';
  const protectedAgent = isProtectedAgent(agent);
  const acpAgent = isAcpAgent(agent);
  const executionLabel = getAgentExecutionLabel(agent);
  const missingModel = isMissingLlmModel(agent);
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
        tabs={TABS}
        activeTab={tab}
        onTabChange={(id) => setTab(id as TabId)}
        right={
          <div style={topBarRightStyle}>
            <div style={headerStatsStyle}>
              <Stat label={acpAgent ? 'execução' : 'modelo'} value={executionLabel} tone={missingModel ? 'warn' : undefined} />
            </div>
            <div style={actionGroupStyle}>
              <Button
                variant={canSave ? 'primary' : 'default'}
                size="sm"
                leftIcon={<Icon name={canSave ? 'Check' : 'Clock'} size="sm" />}
                disabled={!canSave || saveController.status === 'saving'}
                title={
                  saveController.error ??
                  (canSave ? 'Salva as alterações pendentes deste agente' : 'Nenhuma alteração pendente — edições são salvas automaticamente')
                }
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
        {tab === 'skills' && <SkillsTab agent={agent} onOpenSkills={onOpenSkills} />}
        {tab === 'runs' && <RunsTab agent={agent} />}
      </div>
    </div>
  );
}
