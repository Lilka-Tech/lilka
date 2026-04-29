import type { CSSProperties } from 'react';
import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { Stat } from '@/client/lilka/components/molecules/Stat';
import { pickAgentAvatar, pickAgentColor } from '@/client/lilka/features/console/components/FlowCanvas';
import { useAgentSaveController } from '@/client/lilka/hooks/useDebouncedAgentUpdate';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/response-dtos/agent.response-dto';
import { ConfigTab } from './tabs/ConfigTab';
import { PlaygroundTab } from './tabs/PlaygroundTab';
import { PromptTab } from './tabs/PromptTab';
import { RunsTab } from './tabs/RunsTab';
import { SkillsTab } from './tabs/SkillsTab';

type TabId = 'config' | 'prompt' | 'skills' | 'playground' | 'runs';

export interface AgentConfigViewProps {
  agent: AgentResponse;
  onSelectAgent?: (agentId: string) => void;
  onOpenSkills?: () => void;
}

const TABS: Array<{ id: TabId; label: string; icon: IconName }> = [
  { id: 'config', label: 'Configuração', icon: 'Settings' },
  { id: 'prompt', label: 'System Prompt', icon: 'Prompt' },
  { id: 'skills', label: 'Skills & Tools', icon: 'Tool' },
  { id: 'playground', label: 'Playground', icon: 'Play' },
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

const headerActionsStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  marginLeft: 'auto',
  flexShrink: 1,
  minWidth: 0,
  flexWrap: 'wrap',
  justifyContent: 'flex-end',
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
  alignItems: 'flex-end',
  padding: '0 16px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  gap: 0,
  minWidth: 0,
  overflowX: 'auto',
  overflowY: 'hidden',
};

const tabBtnBase: CSSProperties = {
  height: 40,
  padding: '0 14px',
  background: 'transparent',
  border: 0,
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  whiteSpace: 'nowrap',
  flexShrink: 0,
};

/**
 * AgentConfigView — header (avatar, name, stats) + 5-tab interior.
 * Mirrors mock `AgentConfigView` (agent-config.jsx:3-69).
 */
export function AgentConfigView({ agent, onSelectAgent, onOpenSkills }: AgentConfigViewProps) {
  const [tab, setTab] = useState<TabId>('config');
  const saveController = useAgentSaveController(agent.id);
  const utils = trpc.useUtils();
  const duplicateAgent = trpc.agentRouter.createAgent.useMutation({
    onSuccess: (created) => {
      void utils.agentRouter.queryAgents.invalidate();
      if (created?.id) onSelectAgent?.(created.id);
    },
  });
  const color = pickAgentColor(agent.id);
  const avatar = pickAgentAvatar(agent.name);
  const saveLabel = saveController.status === 'saving' ? 'Salvando...' : saveController.status === 'saved' ? 'Salvo' : 'Salvar';

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, minWidth: 0, overflow: 'hidden' }}>
      <div style={headerStyle}>
        <div
          style={{
            width: 44,
            height: 44,
            borderRadius: 10,
            background: color,
            color: '#fff',
            display: 'grid',
            placeItems: 'center',
            fontSize: 24,
            fontFamily: 'var(--lk-ff-mono)',
          }}
        >
          {avatar}
        </div>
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
        <div style={headerActionsStyle}>
          <div style={{ width: 1, height: 28, background: 'var(--lk-divider)' }} />
          <Button
            size="sm"
            leftIcon={<Icon name="Copy" size="sm" />}
            disabled={duplicateAgent.isPending}
            title={duplicateAgent.error?.message}
            onClick={() => {
              duplicateAgent.mutate({
                name: `${agent.name} (cópia)`,
                description: agent.description,
                systemPrompt: agent.systemPrompt,
                modelId: agent.model?.id,
                skillIds: (agent.skills ?? []).map((skill) => skill.id),
                toolPermissions: (agent.toolPermissions ?? []).map((permission) => ({ toolId: permission.toolId })),
                temperature: agent.temperature ?? undefined,
                maxTokens: agent.maxTokens ?? undefined,
                topP: agent.topP ?? undefined,
                presencePenalty: agent.presencePenalty ?? undefined,
                frequencyPenalty: agent.frequencyPenalty ?? undefined,
              });
            }}
          >
            {duplicateAgent.isPending ? 'Duplicando...' : 'Duplicar'}
          </Button>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Icon name="Check" size="sm" />}
            disabled={saveController.status === 'saving'}
            title={saveController.error ?? 'Salva alterações pendentes desta aba'}
            onClick={saveController.flush}
          >
            {saveLabel}
          </Button>
        </div>
      </div>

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
                borderBottom: `2px solid ${active ? 'var(--lk-fg)' : 'transparent'}`,
                color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
                fontSize: 12.5,
                fontWeight: active ? 600 : 500,
              }}
            >
              <Icon name={t.icon} size="sm" />
              {t.label}
            </button>
          );
        })}
      </div>

      <div style={{ flex: 1, minWidth: 0, overflow: 'hidden', background: 'var(--lk-bg-2)' }}>
        {tab === 'config' && <ConfigTab agent={agent} />}
        {tab === 'prompt' && <PromptTab agent={agent} />}
        {tab === 'skills' && <SkillsTab agent={agent} onOpenSkills={onOpenSkills} />}
        {tab === 'playground' && <PlaygroundTab agent={agent} />}
        {tab === 'runs' && <RunsTab agent={agent} />}
      </div>
    </div>
  );
}
