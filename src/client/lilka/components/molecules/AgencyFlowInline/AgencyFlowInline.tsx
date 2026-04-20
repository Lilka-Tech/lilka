import { Fragment } from 'react';
import { Dot } from '../../atoms/Dot';
import { Icon } from '../../atoms/Icon';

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
  /** Optional aggregate metrics rendered on the right (mono). */
  metrics?: { duration: string; cost: string };
}

/**
 * AgencyFlowInline — horizontal agency progress strip with chip-per-agent
 * and connector lines. Mirrors mock `AgencyFlowInline` (chat-mode.jsx:157-184).
 */
export function AgencyFlowInline({ agencyName, agents, activeIdx, metrics }: AgencyFlowInlineProps) {
  return (
    <div
      style={{
        padding: '10px 12px',
        background: 'var(--lk-bg-2)',
        border: '1px solid var(--lk-border)',
        borderRadius: 8,
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        flexWrap: 'wrap',
      }}
    >
      <Icon name="Agency" size="sm" style={{ color: 'var(--lk-accent)' }} />
      <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>{agencyName}</span>
      <div style={{ flex: 1, minWidth: 8 }} />

      {agents.map((a, i) => {
        const done = i < activeIdx;
        const active = i === activeIdx;
        const chipBg = active ? 'var(--lk-run-soft)' : done ? 'var(--lk-ok-soft)' : 'var(--lk-bg-3)';
        const chipFg = active ? 'var(--lk-run)' : done ? 'var(--lk-ok)' : 'var(--lk-fg-3)';
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: agents list is stable per render
          <Fragment key={i}>
            {i > 0 && (
              <div
                style={{
                  width: 20,
                  height: 1,
                  background: i <= activeIdx ? 'var(--lk-ok)' : 'var(--lk-border-strong)',
                }}
              />
            )}
            <div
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
              }}
            >
              {done ? <Icon name="Check" size="sm" /> : active ? <Dot status="run" /> : <Dot status="idle" />}
              {a}
            </div>
          </Fragment>
        );
      })}

      <div
        style={{
          width: 20,
          height: 1,
          background: activeIdx >= agents.length ? 'var(--lk-ok)' : 'var(--lk-border-strong)',
        }}
      />

      {metrics && (
        <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', fontFamily: 'var(--lk-ff-mono)' }}>
          {metrics.duration} · {metrics.cost}
        </div>
      )}
    </div>
  );
}
