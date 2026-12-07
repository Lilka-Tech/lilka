import { type CSSProperties, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { Button } from '../../atoms/Button';
import { Icon } from '../../atoms/Icon';
import { EntityIdentityBadge } from '../EntityIdentityBadge';
import { inputStyle } from '../inputStyle';
import { buildEntry, type PickerEntry, type PickerKind } from './AgentAgencyPicker.helpers';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Panel } from '@/client/lilka/components/ui/panel';
import { Text } from '@/client/lilka/components/ui/text';

export type { PickerKind } from './AgentAgencyPicker.helpers';

type PickerAgent = { id: string; name: string; description?: string | null };
type PickerAgency = { id: string; name: string; steps?: unknown[] | null };

const PICKER_BACKDROP_Z_INDEX = 'calc(var(--lk-z-dropdown) - 1)';
const PICKER_PANEL_Z_INDEX = 'var(--lk-z-dropdown)';

export interface AgentAgencyPickerValue {
  kind: PickerKind;
  id: string;
}

export interface AgentAgencyPickerProps {
  value: AgentAgencyPickerValue | null;
  onChange: (next: AgentAgencyPickerValue) => void;
  /** Compact trigger height (28px vs 32px) — used inside dense headers. */
  compact?: boolean;
  fullWidth?: boolean;
  allowedAgentIds?: string[];
  allowedAgencyIds?: string[];
}

/**
 * AgentAgencyPicker — unified picker that lists agents and agencies in a
 * single popover. Trigger renders the current selection as an identity tile
 * with name and kind. The popover keeps name search and direct selection.
 *
 * Mirrors mock `AgentAgencyPicker` (picker.jsx). Keeps the manual overlay
 * pattern (full-screen click-catcher + fixed panel) instead of the shadcn
 * popover so styling stays local while escaping clipped panes.
 */
export function AgentAgencyPicker({ value, onChange, compact = false, fullWidth = false, allowedAgentIds, allowedAgencyIds }: AgentAgencyPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [floatingStyle, setFloatingStyle] = useState<CSSProperties | null>(null);

  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();

  const agentAllowlist = useMemo(() => (allowedAgentIds ? new Set(allowedAgentIds) : null), [allowedAgentIds]);
  const agencyAllowlist = useMemo(() => (allowedAgencyIds ? new Set(allowedAgencyIds) : null), [allowedAgencyIds]);

  const entries = useMemo<PickerEntry[]>(() => {
    const agents = ((agentsQuery.data ?? []) as PickerAgent[])
      .filter((agent) => (agentAllowlist ? agentAllowlist.has(agent.id) : true))
      .map((a) => buildEntry({ id: a.id, name: a.name, role: a.description || uiText('components.agent.354b2d'), kind: 'agent' }));
    const agencies = ((agenciesQuery.data ?? []) as PickerAgency[])
      .filter((agency) => (agencyAllowlist ? agencyAllowlist.has(agency.id) : true))
      .map((a) =>
        buildEntry({
          id: a.id,
          name: a.name,
          role: `${a.steps?.length ?? 0} steps`,
          kind: 'agency',
        }),
      );
    return [...agents, ...agencies];
  }, [agencyAllowlist, agenciesQuery.data, agentAllowlist, agentsQuery.data]);

  const filtered = useMemo(() => {
    if (!query) return entries;
    const q = query.toLowerCase();
    return entries.filter((e) => e.name.toLowerCase().includes(q));
  }, [entries, query]);

  const selected = useMemo<PickerEntry | null>(() => {
    if (!value) return null;
    return entries.find((e) => e.id === value.id && e.kind === value.kind) ?? null;
  }, [entries, value]);

  const triggerHeight = compact ? 36 : 40;
  const isLoading = agentsQuery.isLoading || agenciesQuery.isLoading;
  const updateFloatingStyle = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const edgePadding = 8;
    const gap = 6;
    const maxPanelHeight = Math.max(180, Math.min(340, viewportHeight - edgePadding * 2 - triggerHeight - gap));
    const preferredWidth = fullWidth ? Math.max(280, rect.width) : 320;
    const width = Math.min(preferredWidth, viewportWidth - edgePadding * 2);
    const left = Math.min(Math.max(edgePadding, rect.left), Math.max(edgePadding, viewportWidth - width - edgePadding));
    const spaceBelow = viewportHeight - rect.bottom - edgePadding;
    const spaceAbove = rect.top - edgePadding;
    const placeAbove = spaceBelow < Math.min(240, maxPanelHeight) && spaceAbove > spaceBelow;
    const top = placeAbove
      ? Math.max(edgePadding, rect.top - gap - maxPanelHeight)
      : Math.min(rect.bottom + gap, viewportHeight - edgePadding - maxPanelHeight);

    setFloatingStyle({ position: 'fixed', top, left, width, maxHeight: maxPanelHeight, zIndex: PICKER_PANEL_Z_INDEX });
  }, [fullWidth, triggerHeight]);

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

  return (
    <div style={{ position: 'relative', width: fullWidth ? '100%' : undefined, minWidth: 0 }}>
      <Button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        style={{
          height: triggerHeight,
          width: fullWidth ? '100%' : undefined,
          minWidth: fullWidth ? 0 : compact ? 190 : 220,
          padding: '0 8px',
          gap: 8,
          justifyContent: 'flex-start',
          borderRadius: 8,
          background: 'var(--lk-bg-2)',
          border: '1px solid var(--lk-border)',
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={isLoading && entries.length === 0}
      >
        {selected ? (
          <>
            <EntityIdentityBadge kind={selected.kind} name={selected.name} size="sm" style={{ width: 24, height: 24, fontSize: 10 }} />
            <Stack align="start" style={{ minWidth: 0, flex: 1, lineHeight: 1.15 }}>
              <span style={{ fontWeight: 650, minWidth: 0, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {selected.name}
              </span>
              <span style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>{kindLabel(selected.kind)}</span>
            </Stack>
          </>
        ) : (
          <Text as="span" tone="muted" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {isLoading ? uiText('components.loading.bca482') : uiText('components.choose.an.agent.or.agency.da064b')}
          </Text>
        )}
        <Icon name="Chev" size="sm" style={{ color: 'var(--lk-fg-3)', marginLeft: 'auto' }} />
      </Button>

      {open &&
        createPortal(
          <>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={uiText('components.close.picker.de9489')}
              style={{ position: 'fixed', inset: 0, zIndex: PICKER_BACKDROP_Z_INDEX, background: 'transparent', border: 0, padding: 0, cursor: 'default' }}
            />
            <Panel
              as="div"
              role="listbox"
              aria-label={uiText('components.choose.an.agent.or.agency.da064b')}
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
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={uiText('components.search.agents.or.agencies.cbcc86')}
                  aria-label={uiText('components.search.agents.or.agencies.cbcc86')}
                  style={{ ...inputStyle, paddingLeft: 28, background: 'var(--lk-bg-2)', width: '100%' }}
                />
              </div>

              <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 1, minHeight: 0 }}>
                {filtered.length === 0 && (
                  <div style={{ padding: 12, fontSize: 11.5, color: 'var(--lk-fg-3)', textAlign: 'center' }}>
                    {isLoading ? uiText('components.loading.bca482') : uiText('components.no.results.0a46d4')}
                  </div>
                )}
                {filtered.map((x) => {
                  const active = value?.id === x.id && value?.kind === x.kind;
                  return (
                    <button
                      type="button"
                      key={`${x.kind}:${x.id}`}
                      onClick={() => {
                        onChange({ kind: x.kind, id: x.id });
                        setOpen(false);
                      }}
                      style={pickerRowStyle(active)}
                    >
                      <EntityIdentityBadge kind={x.kind} name={x.name} size="sm" />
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
                          {x.name}
                        </div>
                        <div
                          style={{
                            fontSize: 10.5,
                            color: 'var(--lk-fg-3)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {kindLabel(x.kind)} · {x.role}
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

function kindLabel(kind: PickerKind): string {
  return kind === 'agency' ? uiText('components.agency.0a20ba') : uiText('components.agent.354b2d');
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
