import { t as uiText } from '@/client/lilka/i18n';
import { Dot } from '../../atoms/Dot';
import { Icon } from '../../atoms/Icon';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Panel } from '@/client/lilka/components/ui/panel';
import { Text } from '@/client/lilka/components/ui/text';

export interface AgencyFlowInlineProps {
  /** Agency display name (muted label on the left). */
  agencyName: string;
  /** Ordered list of step/agent names. */
  agents: string[];
  /**
   * Index of the currently active agent. Use:
   *  - `-1` when nothing has started yet (all idle).
   *  - `agents.length` when every step is finished (all done).
   */
  activeIdx: number;
  /** Optional aggregate duration rendered on the right (mono). */
  metrics?: { duration: string };
}

const agencyFlowShellStyle = {
  margin: 0,
  padding: '10px 12px',
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  flexWrap: 'wrap',
  minWidth: 0,
  minInlineSize: 0,
} as const;

const agencyNameStyle = {
  minWidth: 0,
  maxWidth: 'min(36ch, 100%)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
} as const;

const agentListStyle = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  gap: 6,
  flexWrap: 'wrap',
  minWidth: 0,
  flex: '1 1 220px',
  listStyle: 'none',
  margin: 0,
  padding: 0,
} as const;

const connectorStyle = {
  width: 20,
  minWidth: 12,
  height: 1,
  flex: '0 0 auto',
} as const;

const emptyAgentStyle = {
  padding: '3px 8px',
  borderRadius: 999,
  background: 'var(--lk-bg-3)',
  minHeight: 24,
  display: 'inline-flex',
  alignItems: 'center',
  gap: 5,
  maxWidth: '100%',
} as const;

const metricStyle = {
  fontFamily: 'var(--lk-ff-mono)',
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  maxWidth: '24ch',
} as const;

/**
 * AgencyFlowInline - horizontal agency progress strip with chip-per-agent
 * and connector lines. Mirrors mock `AgencyFlowInline` (chat-mode.jsx:157-184).
 */
export function AgencyFlowInline({ agencyName, agents, activeIdx, metrics }: AgencyFlowInlineProps) {
  const normalizedAgencyName = agencyName.trim() || uiText('components.unnamed.agency.11605d');
  const normalizedAgents = agents.map((agent) => agent.trim()).filter(Boolean);
  const boundedActiveIdx = Math.max(-1, Math.min(activeIdx, normalizedAgents.length));
  const hasAgents = normalizedAgents.length > 0;
  const agencyStatus =
    boundedActiveIdx >= normalizedAgents.length
      ? uiText('components.completed.8fb556')
      : boundedActiveIdx >= 0
        ? uiText('components.of.6ca8c4', { value0: boundedActiveIdx + 1, value1: normalizedAgents.length })
        : uiText('components.waiting.to.start.d22e50');

  return (
    <Panel
      as="fieldset"
      tone="muted"
      radius={8}
      aria-label={uiText('components.agency.workflow.faf8d3', {
        value0: normalizedAgencyName,
        value1: hasAgents ? agencyStatus : uiText('components.no.agents.configured.38d920'),
      })}
      style={agencyFlowShellStyle}
    >
      <Icon name="Agency" size="sm" style={{ color: 'var(--lk-accent)', flex: '0 0 auto' }} />
      <Text as="span" size={11} tone="muted" style={agencyNameStyle} title={normalizedAgencyName}>
        {normalizedAgencyName}
      </Text>

      {hasAgents ? (
        <ul style={agentListStyle}>
          {normalizedAgents.map((agentName, index) => {
            const done = index < boundedActiveIdx;
            const active = index === boundedActiveIdx;
            const chipBg = active ? 'var(--lk-run-soft)' : done ? 'var(--lk-ok-soft)' : 'var(--lk-bg-3)';
            const chipFg = active ? 'var(--lk-run)' : done ? 'var(--lk-ok)' : 'var(--lk-fg-3)';
            const statusLabel = done
              ? uiText('components.completed.d2390e')
              : active
                ? uiText('components.running.bb3647')
                : uiText('components.waiting.74ed7e');
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: agents list is stable per render
              <Inline as="li" key={`${index}-${agentName}`} gap={6} align="center" style={{ minWidth: 0 }}>
                {index > 0 && (
                  <div
                    aria-hidden="true"
                    style={{
                      ...connectorStyle,
                      background: index <= boundedActiveIdx ? 'var(--lk-ok)' : 'var(--lk-border-strong)',
                    }}
                  />
                )}
                <div
                  title={`${agentName}: ${statusLabel}`}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '3px 8px',
                    borderRadius: 999,
                    background: chipBg,
                    color: chipFg,
                    fontSize: 11,
                    fontWeight: 600,
                    minHeight: 24,
                    minWidth: 0,
                    maxWidth: 'min(28ch, 100%)',
                  }}
                >
                  {done ? <Icon name="Check" size="sm" /> : active ? <Dot status="run" /> : <Dot status="idle" />}
                  <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{agentName}</span>
                </div>
              </Inline>
            );
          })}

          <li
            aria-hidden="true"
            style={{
              ...connectorStyle,
              background: boundedActiveIdx >= normalizedAgents.length ? 'var(--lk-ok)' : 'var(--lk-border-strong)',
            }}
          />
        </ul>
      ) : (
        <div style={agentListStyle}>
          <Text as="span" size={11} weight={600} tone="muted" style={emptyAgentStyle} title={uiText('components.no.agents.configured.59ca77')}>
            <Dot status="idle" />
            <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{uiText('components.no.agents.ed6351')}</span>
          </Text>
        </div>
      )}

      {metrics && (
        <Text as="div" size={11} tone="muted" style={metricStyle} title={uiText('components.duration.5f4f58', { value0: metrics.duration })}>
          {metrics.duration}
        </Text>
      )}
    </Panel>
  );
}
