import type { CSSProperties } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { EntityIdentityBadge } from '@/client/lilka/components/molecules/EntityIdentityBadge';
import { Stat } from '@/client/lilka/components/molecules/Stat';
import { useAgentSaveController } from '@/client/lilka/hooks/useDebouncedAgentUpdate';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/response-dtos/agent.response-dto';
import { AgentConversationTab, type AgentManagementTabId } from './tabs/AgentConversationTab';
import { ConfigTab } from './tabs/ConfigTab';
import { PromptTab } from './tabs/PromptTab';
import { RunsTab } from './tabs/RunsTab';
import { SkillsTab } from './tabs/SkillsTab';

type TabId = 'chat' | AgentManagementTabId;

export interface AgentConfigViewProps {
  agent: AgentResponse;
  onSelectAgent?: (agentId: string) => void;
  onOpenSkills?: () => void;
  onRequestDelete?: (agent: AgentResponse) => void;
  isDeleting?: boolean;
  onConversationSelected?: (conversationId: string | null) => void;
}

const TABS: Array<{ id: TabId; label: string; icon: IconName }> = [
  { id: 'chat', label: 'Conversar', icon: 'Chat' },
  { id: 'config', label: 'Configuração', icon: 'Settings' },
  { id: 'prompt', label: 'System Prompt', icon: 'Prompt' },
  { id: 'skills', label: 'Capabilities', icon: 'Tool' },
  { id: 'runs', label: 'Runs', icon: 'List' },
];

const headerStyle: CSSProperties = {
  padding: '16px 24px',
  borderBottom: '1px solid var(--lk-border)',
  display: 'flex',
  alignItems: 'center',
  gap: 14,
  background: 'var(--lk-bg)',
  flexWrap: 'wrap',
  minWidth: 0,
  overflow: 'hidden',
};

const headerStatsStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 14,
  fontFamily: 'var(--lk-ff-mono)',
  flexWrap: 'wrap',
  minWidth: 0,
  flexShrink: 1,
  justifyContent: 'flex-end',
};

const tabsBarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  padding: '8px 18px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  gap: 8,
  minWidth: 0,
  overflow: 'hidden',
  flexWrap: 'wrap',
};

const tabBtnBase: CSSProperties = {
  height: 36,
  padding: '0 12px',
  background: 'transparent',
  border: '1px solid transparent',
  borderRadius: 8,
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 6,
  whiteSpace: 'nowrap',
  flex: '1 1 132px',
  minWidth: 0,
};

/**
 * AgentConfigView — header (avatar, name, stats) + 5-tab interior.
 * Mirrors mock `AgentConfigView` (agent-config.jsx:3-69).
 */
export function AgentConfigView({ agent, onSelectAgent, onOpenSkills, onRequestDelete, isDeleting = false, onConversationSelected }: AgentConfigViewProps) {
  const [tab, setTab] = useState<TabId>('chat');
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const saveController = useAgentSaveController(agent.id);
  const utils = trpc.useUtils();
  const duplicateAgent = trpc.agentRouter.createAgent.useMutation({
    onSuccess: (created) => {
      void utils.agentRouter.queryAgents.invalidate();
      if (created?.id) onSelectAgent?.(created.id);
    },
  });
  const saveLabel = saveController.status === 'saving' ? 'Salvando...' : saveController.status === 'saved' ? 'Salvo' : 'Salvar';

  useEffect(() => {
    setTab('chat');
    setSelectedConversationId(null);
    onConversationSelected?.(null);
  }, [onConversationSelected]);

  const handleSelectConversation = useCallback(
    (conversationId: string | null) => {
      setSelectedConversationId(conversationId);
      onConversationSelected?.(conversationId);
    },
    [onConversationSelected],
  );

  const handleDuplicate = () => {
    duplicateAgent.mutate({
      name: `${agent.name} (cópia)`,
      emoji: agent.emoji ?? undefined,
      description: agent.description,
      systemPrompt: agent.systemPrompt,
      modelId: agent.model?.id,
      skillIds: (agent.skills ?? []).map((skill) => skill.id),
      toolPermissions: (agent.toolPermissions ?? []).map((permission) => ({ toolId: permission.toolId })),
      mcpPermissions: (agent.mcpPermissions ?? []).map((permission) => ({ mcpId: permission.mcpId })),
      temperature: agent.temperature ?? undefined,
      maxTokens: agent.maxTokens ?? undefined,
      topP: agent.topP ?? undefined,
      presencePenalty: agent.presencePenalty ?? undefined,
      frequencyPenalty: agent.frequencyPenalty ?? undefined,
    });
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, minWidth: 0, overflow: 'hidden' }}>
      {tab !== 'chat' && (
        <div style={headerStyle}>
          <EntityIdentityBadge kind="agent" name={agent.name} emoji={agent.emoji} size="lg" />
          <div style={{ flex: '1 1 260px', minWidth: 0, overflow: 'hidden' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <div style={{ fontSize: 18, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{agent.name}</div>
              <Chip>v1</Chip>
            </div>
            <div
              style={{
                fontSize: 12.5,
                color: 'var(--lk-fg-3)',
                marginTop: 2,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {agent.description}
            </div>
          </div>
          <div style={headerStatsStyle}>
            <Stat label="skills" value={(agent.skills ?? []).length} />
            <Stat label="tools" value={(agent.toolPermissions ?? []).length} />
            <Stat label="modelo" value={agent.model?.name ?? '—'} />
          </div>
        </div>
      )}

      <div style={tabsBarStyle}>
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              style={{
                ...tabBtnBase,
                borderColor: active ? 'var(--lk-accent)' : 'var(--lk-border)',
                background: active ? 'var(--lk-accent-soft)' : 'var(--lk-panel)',
                color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
                fontSize: 12.5,
                fontWeight: active ? 600 : 500,
              }}
            >
              <Icon name={t.icon} size="sm" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      <div style={{ flex: 1, minWidth: 0, overflow: 'hidden', background: 'var(--lk-bg-2)' }}>
        {tab === 'chat' && (
          <AgentConversationTab agent={agent} selectedConversationId={selectedConversationId} onSelectConversation={handleSelectConversation} />
        )}
        {tab === 'config' && (
          <ConfigTab
            agent={agent}
            actions={{
              saveLabel,
              isSaving: saveController.status === 'saving',
              saveError: saveController.error,
              duplicatePending: duplicateAgent.isPending,
              duplicateError: duplicateAgent.error?.message,
              isDeleting,
              onSave: saveController.flush,
              onDuplicate: handleDuplicate,
              onDelete: () => onRequestDelete?.(agent),
            }}
          />
        )}
        {tab === 'prompt' && <PromptTab agent={agent} />}
        {tab === 'skills' && <SkillsTab agent={agent} onOpenSkills={onOpenSkills} />}
        {tab === 'runs' && (
          <RunsTab
            agent={agent}
            onContinueConversation={(conversationId) => {
              handleSelectConversation(conversationId);
              setTab('chat');
            }}
          />
        )}
      </div>
    </div>
  );
}
