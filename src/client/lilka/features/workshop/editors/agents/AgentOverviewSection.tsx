import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { isSystemOneAgent } from '@/client/lilka/utils/agent-cognitive-kind';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';

const rootStyle: CSSProperties = {
  padding: 24,
  display: 'flex',
  flexDirection: 'column',
  gap: 20,
  maxWidth: 'var(--lk-content-max)',
  margin: '0 auto',
  width: '100%',
  boxSizing: 'border-box',
};

const cardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  background: 'var(--lk-panel)',
  overflow: 'hidden',
};

const cardHeaderStyle: CSSProperties = {
  padding: '16px 16px 0',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
};

const cardTitleStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 700,
  color: 'var(--lk-fg-2)',
};

const cardBodyStyle: CSSProperties = {
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
};

const metricRowStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 8,
};

const metricPillStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
  padding: '4px 10px',
  fontSize: 11,
  fontWeight: 600,
  display: 'flex',
  gap: 4,
  alignItems: 'center',
  color: 'var(--lk-fg-3)',
};

const quickLinksStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
  gap: 8,
};

const quickLinkStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '10px 12px',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg)',
  cursor: 'pointer',
  fontFamily: 'var(--lk-ff)',
  fontSize: 12,
  fontWeight: 500,
  color: 'var(--lk-fg-2)',
  textAlign: 'left',
  width: '100%',
  transition: 'border-color 0.1s',
};

interface AgentOverviewSectionProps {
  agent: AgentResponse;
  onNavigate: (section: string) => void;
}

export function AgentOverviewSection({ agent, onNavigate }: AgentOverviewSectionProps) {
  const systemOne = isSystemOneAgent(agent);
  const permissions = agent.toolCallPermissions ?? [];
  const skills = new Set(permissions.filter((item) => item.kind === 'skill' && item.skillId).map((item) => item.skillId));
  const tools = new Set(permissions.filter((item) => item.kind === 'tool' && item.toolId).map((item) => item.toolId));
  const mcps = new Set(permissions.filter((item) => item.kind === 'mcp' && item.mcpId).map((item) => item.mcpId));
  const activeDomains = agent.explorationConfig?.enabledDomains?.length ? agent.explorationConfig.enabledDomains : ['filesystem', 'code', 'git_review', 'mcp'];
  const selectionStrategy = agent.explorationConfig?.selectionStrategy ?? 'choice';

  return (
    <div style={rootStyle}>
      <Text role="note" as="p" size={12} tone="muted">
        {uiText('harness.implementation.ui.33')}
      </Text>
      {/* Identity card */}
      <div style={cardStyle}>
        <div style={cardHeaderStyle}>
          <span style={cardTitleStyle}>{uiText('components.identity.75d067')}</span>
          <Button
            variant="ghost"
            size="sm"
            aria-label={`${uiText('chat.edit.2b5f23')} ${uiText('components.identity.75d067')}`}
            onClick={() => onNavigate('identity')}
            style={{ height: 24, fontSize: 11 }}
          >
            {uiText('chat.edit.2b5f23')}
          </Button>
        </div>
        <div style={cardBodyStyle}>
          <div style={metricRowStyle}>
            <span style={metricPillStyle}>
              <Icon name="Zap" size="sm" /> {uiText(systemOne ? 'agents.cognitive.badge.system1' : 'agents.cognitive.badge.system2')}
            </span>
            <span style={metricPillStyle}>
              <Icon name="User" size="sm" /> {agent.type === 'system' ? uiText('components.system.c00416') : uiText('chat.user.f32c13')}
            </span>
            {systemOne ? (
              <span style={metricPillStyle}>
                <Icon name="Model" size="sm" />{' '}
                {typeof agent.model?.name === 'string' && agent.model.name.trim() ? agent.model.name : uiText('agents.system1.inheritedModelLabel')}
              </span>
            ) : (
              agent.type !== 'acp' &&
              agent.model && (
                <span style={metricPillStyle}>
                  <Icon name="Model" size="sm" /> {typeof agent.model.name === 'string' ? agent.model.name : uiText('workshop.model.not.identified.a13ef2')}
                </span>
              )
            )}
            {!systemOne && agent.acpProvider && (
              <span style={metricPillStyle}>
                <Icon name="Web" size="sm" /> ACP
              </span>
            )}
            {!systemOne && agent.temperature != null && <span style={metricPillStyle}>Temp: {String(agent.temperature)}</span>}
            {systemOne && (
              <>
                <span style={metricPillStyle}>
                  {uiText('agents.overview.system1Strategy')}: {selectionStrategy}
                </span>
                <span style={metricPillStyle}>
                  {uiText('agents.overview.system1Domains')}: {activeDomains.join(', ')}
                </span>
              </>
            )}
          </div>
          {agent.description && (
            <Text as="p" size={12} tone="muted" leading={1.5} style={{ margin: 0 }}>
              {agent.description}
            </Text>
          )}
        </div>
      </div>

      {/* Capabilities card */}
      <div style={cardStyle}>
        <div style={cardHeaderStyle}>
          <span style={cardTitleStyle}>{uiText('components.capabilities.a4a9d4')}</span>
          <Button
            variant="ghost"
            size="sm"
            aria-label={`${uiText('components.manage.e6c8ac')} ${uiText('components.capabilities.a4a9d4')}`}
            onClick={() => onNavigate('capabilities')}
            style={{ height: 24, fontSize: 11 }}
          >
            {uiText('components.manage.e6c8ac')}
          </Button>
        </div>
        <div style={cardBodyStyle}>
          <div style={metricRowStyle}>
            {systemOne ? (
              <>
                <span style={metricPillStyle}>
                  <Icon name="Tool" size="sm" /> {uiText('agents.capabilities.system1NativePacks')}: {activeDomains.join(', ')}
                </span>
                <span style={metricPillStyle}>
                  <Icon name="Web" size="sm" /> {mcps.size} {uiText('components.selected.mcps.700130')}
                </span>
              </>
            ) : (
              <>
                <span style={metricPillStyle}>
                  <Icon name="Sparkles" size="sm" /> {skills.size} {uiText('components.selected.skills.3b919e')}
                </span>
                <span style={metricPillStyle}>
                  <Icon name="Tool" size="sm" /> {tools.size} {uiText('components.selected.tools.3e859e')}
                </span>
                <span style={metricPillStyle}>
                  <Icon name="Web" size="sm" /> {mcps.size} {uiText('components.selected.mcps.700130')}
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Prompt card */}
      <div style={cardStyle}>
        <div style={cardHeaderStyle}>
          <span style={cardTitleStyle}>{systemOne ? uiText('agents.prompt.system1Title') : 'Prompt'}</span>
          <Button
            variant="ghost"
            size="sm"
            aria-label={`${uiText('chat.edit.2b5f23')} Prompt`}
            onClick={() => onNavigate('prompt')}
            style={{ height: 24, fontSize: 11 }}
          >
            {uiText('chat.edit.2b5f23')}
          </Button>
        </div>
        <div style={cardBodyStyle}>
          <Text as="p" size={12} tone="muted" leading={1.5} style={{ margin: 0 }}>
            {agent.systemPrompt
              ? `${agent.systemPrompt.slice(0, 200)}${agent.systemPrompt.length > 200 ? '...' : ''}`
              : uiText('workshop.no.prompt.configured.d2c519')}
          </Text>
        </div>
      </div>

      {/* Quick links */}
      <div style={cardStyle}>
        <div style={cardHeaderStyle}>
          <span style={cardTitleStyle}>{uiText('workshop.shortcuts.c7f81c')}</span>
        </div>
        <div style={cardBodyStyle}>
          <div style={quickLinksStyle}>
            <button type="button" style={quickLinkStyle} onClick={() => onNavigate('prompt')}>
              <Icon name="Prompt" size="sm" /> {uiText('workshop.edit.prompt.6db8d0')}
            </button>
            <button type="button" style={quickLinkStyle} onClick={() => onNavigate('capabilities')}>
              <Icon name="Tool" size="sm" /> {uiText('components.manage.capabilities.900372')}
            </button>
            <button type="button" style={quickLinkStyle} onClick={() => onNavigate('hooks')}>
              <Icon name="Bolt" size="sm" /> Hooks
            </button>
            <button type="button" style={quickLinkStyle} onClick={() => onNavigate('identity')}>
              <Icon name="Settings" size="sm" /> {uiText('components.configure.identity.dc2623')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
