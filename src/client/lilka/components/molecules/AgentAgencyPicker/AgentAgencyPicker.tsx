import { type CSSProperties, useMemo, useState } from 'react';
import { trpc } from '@/client/lilka/service';
import { Icon } from '../../atoms/Icon';
import { EntityIdentityBadge } from '../EntityIdentityBadge';
import { inputStyle } from '../inputStyle';
import { buildEntry, type PickerEntry, type PickerKind } from './AgentAgencyPicker.helpers';

export type { PickerKind } from './AgentAgencyPicker.helpers';

type PickerAgent = { id: string; name: string; description?: string | null; emoji?: string | null };
type PickerAgency = { id: string; name: string; emoji?: string | null; steps?: unknown[] | null };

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
}

/**
 * AgentAgencyPicker — unified picker that lists agents and agencies in a
 * single popover. Trigger renders the current selection as an identity tile
 * with name and kind. The popover keeps name search and direct selection.
 *
 * Mirrors mock `AgentAgencyPicker` (picker.jsx). Keeps the manual overlay
 * pattern (full-screen click-catcher + absolute panel) instead of the shadcn
 * popover so styling stays inside ``.
 */
export function AgentAgencyPicker({ value, onChange, compact = false, fullWidth = false }: AgentAgencyPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();

  const entries = useMemo<PickerEntry[]>(() => {
    const agents = ((agentsQuery.data ?? []) as PickerAgent[]).map((a) =>
      buildEntry({ id: a.id, name: a.name, role: a.description || 'Agente', kind: 'agent', emoji: a.emoji }),
    );
    const agencies = ((agenciesQuery.data ?? []) as PickerAgency[]).map((a) =>
      buildEntry({
        id: a.id,
        name: a.name,
        role: `${a.steps?.length ?? 0} steps`,
        kind: 'agency',
        emoji: a.emoji,
      }),
    );
    return [...agents, ...agencies];
  }, [agentsQuery.data, agenciesQuery.data]);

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

  return (
    <div style={{ position: 'relative', width: fullWidth ? '100%' : undefined, minWidth: 0 }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="lk-btn"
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
            <EntityIdentityBadge kind={selected.kind} name={selected.name} emoji={selected.emoji} size="sm" style={{ width: 24, height: 24, fontSize: 10 }} />
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', minWidth: 0, flex: 1, lineHeight: 1.15 }}>
              <span style={{ fontWeight: 650, minWidth: 0, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {selected.name}
              </span>
              <span style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>{kindLabel(selected.kind)}</span>
            </div>
          </>
        ) : (
          <span style={{ color: 'var(--lk-fg-3)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {isLoading ? 'Carregando…' : 'Escolher agente ou agência'}
          </span>
        )}
        <Icon name="Chev" size="sm" style={{ color: 'var(--lk-fg-3)', marginLeft: 'auto' }} />
      </button>

      {open && (
        <>
          {/* Click-outside catcher */}
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Fechar seletor"
            style={{ position: 'fixed', inset: 0, zIndex: 80, background: 'transparent', border: 0, padding: 0, cursor: 'default' }}
          />
          <div
            role="listbox"
            style={{
              position: 'absolute',
              top: 'calc(100% + 6px)',
              left: 0,
              width: fullWidth ? '100%' : 320,
              minWidth: fullWidth ? 280 : undefined,
              zIndex: 81,
              background: 'var(--lk-panel)',
              border: '1px solid var(--lk-border)',
              borderRadius: 10,
              boxShadow: 'var(--lk-sh-pop, var(--lk-sh-3))',
              padding: 6,
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            <div style={{ position: 'relative', marginBottom: 2 }}>
              <Icon name="Search" size="sm" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
              <input
                /* biome-ignore lint/a11y/noAutofocus: popover input deserves immediate focus on open */
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar agente ou agência…"
                style={{ ...inputStyle, paddingLeft: 28, background: 'var(--lk-bg-2)', width: '100%' }}
              />
            </div>

            <div style={{ maxHeight: 340, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 1 }}>
              {filtered.length === 0 && (
                <div style={{ padding: 12, fontSize: 11.5, color: 'var(--lk-fg-3)', textAlign: 'center' }}>
                  {isLoading ? 'Carregando…' : 'Nenhum resultado.'}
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
                    <EntityIdentityBadge kind={x.kind} name={x.name} emoji={x.emoji} size="sm" />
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
          </div>
        </>
      )}
    </div>
  );
}

function kindLabel(kind: PickerKind): string {
  return kind === 'agency' ? 'Agência' : 'Agente';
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
