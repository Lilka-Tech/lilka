import { type CSSProperties, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { t as uiText } from '@/client/lilka/i18n';
import { isAcpAgent } from '@/client/lilka/utils/agentPresentation';
import { Button } from '../../atoms/Button';
import { Icon } from '../../atoms/Icon';
import { buildEntry, type PickerEntry } from '../AgentAgencyPicker/AgentAgencyPicker.helpers';
import { EntityIdentityBadge } from '../EntityIdentityBadge';
import { inputStyle } from '../inputStyle';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Panel } from '@/client/lilka/components/ui/panel';
import { Text } from '@/client/lilka/components/ui/text';

export type AgentPickerItem = {
  id: string;
  name: string;
  description?: string | null;
  type?: string;
  acpCommand?: string | null;
  acpProvider?: { id: string } | null;
  executionSequence?: Array<{ type: string }> | null;
};

export interface AgentPickerProps {
  value: string | null;
  onChange: (agentId: string) => void;
  agents: AgentPickerItem[];
  disabled?: boolean;
  compact?: boolean;
}

const PICKER_BACKDROP_Z_INDEX = 'calc(var(--lk-z-dropdown) - 1)';
const PICKER_PANEL_Z_INDEX = 'var(--lk-z-dropdown)';

export function AgentPicker({ value, onChange, agents, disabled = false, compact = true }: AgentPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [floatingStyle, setFloatingStyle] = useState<CSSProperties | null>(null);

  const entries = useMemo<PickerEntry[]>(() => {
    return agents.map((agent) =>
      buildEntry({
        id: agent.id,
        name: agent.name,
        role: isAcpAgent(agent)
          ? `ACP · ${agent.description || uiText('components.external.agent.f0e5e0')}`
          : agent.description || uiText('components.agent.354b2d'),
        kind: 'agent',
      }),
    );
  }, [agents]);

  const filtered = useMemo(() => {
    if (!query) return entries;
    const q = query.toLowerCase();
    return entries.filter((entry) => entry.name.toLowerCase().includes(q) || entry.role.toLowerCase().includes(q));
  }, [entries, query]);

  const selected = useMemo(() => entries.find((entry) => entry.id === value) ?? null, [entries, value]);

  const triggerHeight = compact ? 22 : 40;

  const updateFloatingStyle = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const edgePadding = 8;
    const gap = 6;
    const width = Math.min(300, viewportWidth - edgePadding * 2);
    // Show the whole agent list without forcing a scroll/expand for typical
    // counts: cap at most of the viewport height (falling back to a scroll only
    // for very long lists) instead of a fixed 320px that clipped a few agents.
    const maxPanelHeight = Math.max(180, Math.min(viewportHeight - edgePadding * 2 - triggerHeight - gap, Math.round(viewportHeight * 0.7)));
    const left = Math.min(Math.max(edgePadding, rect.right - width), Math.max(edgePadding, viewportWidth - width - edgePadding));
    const spaceBelow = viewportHeight - rect.bottom - edgePadding;
    const spaceAbove = rect.top - edgePadding;
    const placeAbove = spaceBelow < Math.min(220, maxPanelHeight) && spaceAbove > spaceBelow;
    const top = placeAbove
      ? Math.max(edgePadding, rect.top - gap - maxPanelHeight)
      : Math.min(rect.bottom + gap, viewportHeight - edgePadding - maxPanelHeight);

    setFloatingStyle({ position: 'fixed', top, left, width, maxHeight: maxPanelHeight, zIndex: PICKER_PANEL_Z_INDEX });
  }, [triggerHeight]);

  useLayoutEffect(() => {
    if (!open) {
      setFloatingStyle(null);
      return;
    }

    updateFloatingStyle();
    window.addEventListener('resize', updateFloatingStyle);
    window.addEventListener('scroll', updateFloatingStyle, true);
    return () => {
      window.removeEventListener('resize', updateFloatingStyle);
      window.removeEventListener('scroll', updateFloatingStyle, true);
    };
  }, [open, updateFloatingStyle]);

  if (compact) {
    return (
      <Inline align="center" style={{ position: 'relative', minWidth: 0 }}>
        <select
          className="lk-select lk-control-compact"
          value={value ?? ''}
          onChange={(event) => {
            if (!event.target.value) return;
            onChange(event.target.value);
          }}
          disabled={disabled || agents.length === 0}
          aria-label={selected ? uiText('components.agent.4393ae', { value0: selected.name }) : uiText('components.select.agent.9aa742')}
          style={{
            ...inputStyle,
            width: 'auto',
            minWidth: 112,
            maxWidth: 180,
            minHeight: 28,
            height: 28,
            appearance: 'none',
            padding: '0 24px 0 8px',
            border: '1px solid var(--lk-border)',
            borderRadius: 6,
            background: 'transparent',
            fontSize: 11.5,
            fontWeight: 550,
            cursor: 'pointer',
            textOverflow: 'ellipsis',
          }}
        >
          <option value="" disabled hidden>
            {uiText('components.select.agent.9aa742')}
          </option>
          {value && !selected && (
            <option value={value} disabled>
              {uiText('components.agent.unavailable.0f7897')}
            </option>
          )}
          {agents.map((agent) => (
            <option key={agent.id} value={agent.id}>
              {agent.name}
              {isAcpAgent(agent) ? ' · ACP' : ''}
            </option>
          ))}
        </select>
        <Icon
          name="Chev"
          size="sm"
          style={{ position: 'absolute', right: 7, width: 10, height: 10, color: 'var(--lk-fg-3)', opacity: 0.6, pointerEvents: 'none' }}
        />
      </Inline>
    );
  }

  return (
    <div style={{ position: 'relative', minWidth: 0 }}>
      <Button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((current) => !current)}
        disabled={disabled || agents.length === 0}
        style={{
          height: triggerHeight,
          minHeight: compact ? 22 : undefined,
          minWidth: compact ? 0 : 180,
          maxWidth: 220,
          padding: compact ? '0 6px' : '0 8px',
          gap: compact ? 4 : 6,
          justifyContent: 'flex-start',
          borderRadius: compact ? 5 : 8,
          background: compact ? 'transparent' : 'var(--lk-bg-2)',
          border: compact ? 'none' : '1px solid var(--lk-border)',
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={selected ? uiText('components.agent.4393ae', { value0: selected.name }) : uiText('components.select.agent.9aa742')}
      >
        {selected ? (
          <>
            {!compact && <EntityIdentityBadge kind="agent" name={selected.name} size="sm" />}
            <span
              style={{
                fontWeight: compact ? 550 : 600,
                fontSize: compact ? 11.5 : 12,
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {selected.name}
            </span>
          </>
        ) : (
          <Text as="span" size={12} tone="muted">{uiText('components.agent.354b2d')}</Text>
        )}
        <Icon
          name="Chev"
          size="sm"
          style={{
            color: 'var(--lk-fg-3)',
            marginLeft: compact ? 0 : 'auto',
            width: compact ? 10 : undefined,
            height: compact ? 10 : undefined,
            flexShrink: 0,
            opacity: 0.6,
          }}
        />
      </Button>

      {open &&
        createPortal(
          <>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={uiText('components.close.agent.picker.37aff8')}
              style={{ position: 'fixed', inset: 0, zIndex: PICKER_BACKDROP_Z_INDEX, background: 'transparent', border: 0, padding: 0, cursor: 'default' }}
            />
            <Panel
              as="div"
              role="listbox"
              aria-label={uiText('components.agents.9930c6')}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.stopPropagation();
                  setOpen(false);
                  triggerRef.current?.focus();
                }
              }}
              tone="solid"
              radius={10}
              padding={6}
              style={{
                ...floatingStyle,
                visibility: floatingStyle ? 'visible' : 'hidden',
                boxShadow: 'var(--lk-sh-pop, var(--lk-sh-3))',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              <div style={{ position: 'relative', marginBottom: 2, flex: '0 0 auto' }}>
                <Icon name="Search" size="sm" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
                <input
                  /* biome-ignore lint/a11y/noAutofocus: popover input deserves immediate focus on open */
                  autoFocus
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={uiText('components.search.agents.f7e4b0')}
                  aria-label={uiText('components.search.agents.f7e4b0')}
                  style={{ ...inputStyle, paddingLeft: 28, background: 'var(--lk-bg-2)', width: '100%' }}
                />
              </div>

              <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 1, minHeight: 0 }}>
                {filtered.length === 0 && (
                  <div style={{ padding: 12, fontSize: 11.5, color: 'var(--lk-fg-3)', textAlign: 'center' }}>{uiText('components.no.agents.found.56460b')}</div>
                )}
                {filtered.map((entry) => {
                  const active = value === entry.id;
                  return (
                    <button
                      type="button"
                      key={entry.id}
                      onClick={() => {
                        onChange(entry.id);
                        setOpen(false);
                      }}
                      style={pickerRowStyle(active)}
                    >
                      <EntityIdentityBadge kind="agent" name={entry.name} size="sm" />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            fontWeight: 600,
                            fontSize: 12.5,
                            color: active ? 'var(--lk-accent)' : 'var(--lk-fg)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {entry.name}
                        </div>
                        <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {entry.role}
                        </div>
                      </div>
                      {active && <Icon name="Check" size="sm" style={{ color: 'var(--lk-accent)' }} />}
                    </button>
                  );
                })}
              </div>
            </Panel>
          </>,
          document.body,
        )}
    </div>
  );
}

function pickerRowStyle(active: boolean): CSSProperties {
  return {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '8px 9px',
    borderRadius: 7,
    border: '1px solid transparent',
    background: active ? 'var(--lk-accent-soft)' : 'transparent',
    color: 'var(--lk-fg)',
    cursor: 'pointer',
    textAlign: 'left',
    fontFamily: 'inherit',
  };
}
