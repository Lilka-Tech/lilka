import { useState } from 'react';
import { TopBar, type TopBarTabDef } from '@/client/lilka/components/molecules/TopBar';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useAgentSaveController } from '@/client/lilka/hooks/useDebouncedAgentUpdate';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { ConfigTab } from './tabs/ConfigTab';
import { PromptTab } from './tabs/PromptTab';
import { RunsTab } from './tabs/RunsTab';
import { SkillsTab } from './tabs/SkillsTab';

type TabId = 'prompt' | 'config' | 'skills' | 'runs';

export interface AgentConfigViewProps {
  agent: AgentResponse;
  onSelectAgent?: (agentId: string) => void;
  onOpenSkills?: () => void;
  onRequestDelete?: (agent: AgentResponse) => void;
  isDeleting?: boolean;
}

const TABS: TopBarTabDef[] = [
  { id: 'prompt', label: 'Prompt', icon: 'File' },
  { id: 'config', label: 'Identidade', icon: 'Settings' },
  { id: 'skills', label: 'Capacidades', icon: 'Tool' },
  { id: 'runs', label: 'Execuções', icon: 'List' },
];

const LILKA_ASSISTANT_NAMES = new Set(['Assistente Geral', 'Orch']);

function isProtectedAgent(agent: AgentResponse): boolean {
  return agent.type === 'system' || LILKA_ASSISTANT_NAMES.has(agent.name);
}

export function AgentConfigView({ agent, onOpenSkills, onRequestDelete, isDeleting = false }: AgentConfigViewProps) {
  const [tab, setTab] = useState<TabId>('prompt');
  const saveController = useAgentSaveController(agent.id);

  const protectedAgent = isProtectedAgent(agent);
  const saveLabel =
    saveController.status === 'saving'
      ? 'Salvando...'
      : saveController.status === 'dirty'
        ? 'Salvar alterações'
        : saveController.status === 'error'
          ? 'Tentar salvar'
          : 'Salvo';

  const configActions = protectedAgent
    ? undefined
    : {
        saveLabel,
        isSaving: saveController.status === 'saving',
        saveError: saveController.error,
        isDeleting,
        onSave: saveController.flush,
        onDelete: () => onRequestDelete?.(agent),
      };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, minWidth: 0, overflow: 'hidden' }}>
      <TopBar ariaLabel="Configuração do agente" tabs={TABS} activeTab={tab} onTabChange={(id) => setTab(id as TabId)} />

      {saveController.error && (
        <InlineStatus tone="error" compact style={{ margin: '10px 22px 0' }}>
          {saveController.error}
        </InlineStatus>
      )}

      <div style={{ flex: 1, minHeight: 0, minWidth: 0, overflowY: 'auto', overflowX: 'hidden', background: 'var(--lk-bg-2)' }} role="tabpanel">
        {tab === 'prompt' && <PromptTab agent={agent} />}
        {tab === 'config' && <ConfigTab agent={agent} actions={configActions} />}
        {tab === 'skills' && <SkillsTab agent={agent} onOpenSkills={onOpenSkills} />}
        {tab === 'runs' && <RunsTab agent={agent} />}
      </div>
    </div>
  );
}
