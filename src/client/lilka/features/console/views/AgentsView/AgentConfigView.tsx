import { useState } from 'react';
import { TopBar, type TopBarTabDef } from '@/client/lilka/components/molecules/TopBar';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { ScopedHookConfiguration } from '@/client/lilka/features/hooks';
import { useAgentSaveController } from '@/client/lilka/hooks/useDebouncedAgentUpdate';
import { t as uiText } from '@/client/lilka/i18n';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { isNativeAgentIdentity } from '@/server/shared/types/native-agent-identity';
import { ConfigTab } from './tabs/ConfigTab';
import { PromptTab } from './tabs/PromptTab';
import { RunsTab } from './tabs/RunsTab';
import { SkillsTab } from './tabs/SkillsTab';

type TabId = 'prompt' | 'config' | 'skills' | 'hooks' | 'runs';

export interface AgentConfigViewProps {
  agent: AgentResponse;
  onSelectAgent?: (agentId: string) => void;
  onOpenSkills?: () => void;
  onRequestDelete?: (agent: AgentResponse) => void;
  isDeleting?: boolean;
}

const TABS: TopBarTabDef[] = [
  { id: 'prompt', label: 'Prompt', icon: 'File' },
  { id: 'config', label: uiText('components.identity.75d067'), icon: 'Settings' },
  { id: 'skills', label: uiText('components.capabilities.a4a9d4'), icon: 'Tool' },
  { id: 'hooks', label: 'Hooks', icon: 'Settings' },
  { id: 'runs', label: uiText('console.runs.e5187d'), icon: 'List' },
];

export function AgentConfigView({ agent, onOpenSkills, onRequestDelete, isDeleting = false }: AgentConfigViewProps) {
  const [tab, setTab] = useState<TabId>('prompt');
  const saveController = useAgentSaveController(agent.id);

  const protectedAgent = isNativeAgentIdentity(agent);
  const saveLabel = agentSaveLabel(saveController.status);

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
      <TopBar ariaLabel={uiText('console.agent.configuration.85b877')} tabs={TABS} activeTab={tab} onTabChange={(id) => setTab(id as TabId)} />

      {saveController.error && (
        <InlineStatus tone="error" compact style={{ margin: '10px 22px 0' }}>
          {saveController.error}
        </InlineStatus>
      )}

      <div style={{ flex: 1, minHeight: 0, minWidth: 0, overflowY: 'auto', overflowX: 'hidden', background: 'var(--lk-bg-2)' }} role="tabpanel">
        {tab === 'prompt' && <PromptTab agent={agent} />}
        {tab === 'config' && <ConfigTab agent={agent} actions={configActions} />}
        {tab === 'skills' && <SkillsTab agent={agent} onOpenSkills={onOpenSkills} />}
        {tab === 'hooks' && (
          <div style={{ padding: '20px clamp(16px, 4vw, 28px)', maxWidth: 'var(--lk-content-max)', margin: '0 auto' }}>
            <ScopedHookConfiguration owner={{ type: 'agent', id: agent.id }} inheritedScopes={agent.scopeProjectId ? ['user', 'project'] : ['user']} />
          </div>
        )}
        {tab === 'runs' && <RunsTab agent={agent} />}
      </div>
    </div>
  );
}

function agentSaveLabel(status: string): string {
  if (status === 'saving') return uiText('common.saving');
  if (status === 'dirty') return uiText('console.save.changes.3bbd53');
  if (status === 'error') return uiText('console.try.saving.8df12b');
  return uiText('components.saved.d569ac');
}
