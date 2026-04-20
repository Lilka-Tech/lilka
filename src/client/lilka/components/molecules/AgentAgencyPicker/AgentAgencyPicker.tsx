import { useMemo, useState } from 'react';
import { trpc } from '@/client/lilka/service';
import { Chip } from '../../atoms/Chip';
import { Icon } from '../../atoms/Icon';
import { Kbd } from '../../atoms/Kbd';
import { inputStyle } from '../inputStyle';
import { buildEntry, type PickerEntry, type PickerKind } from './AgentAgencyPicker.helpers';

export type { PickerKind } from './AgentAgencyPicker.helpers';

export interface AgentAgencyPickerValue {
  kind: PickerKind;
  id: string;
}

export interface AgentAgencyPickerProps {
  value: AgentAgencyPickerValue | null;
  onChange: (next: AgentAgencyPickerValue) => void;
  /** Compact trigger height (28px vs 32px) — used inside dense headers. */
  compact?: boolean;
}

/**
 * AgentAgencyPicker — unified picker that lists agents and agencies in a
 * single popover. Trigger renders the current selection as an avatar tile +
 * name + kind chip; popover offers search and a "Novo" call-to-action.
 *
 * Mirrors mock `AgentAgencyPicker` (picker.jsx). Keeps the manual overlay
 * pattern (full-screen click-catcher + absolute panel) instead of the shadcn
 * popover so styling stays inside ``.
 */
export function AgentAgencyPicker({ value, onChange, compact = false }: AgentAgencyPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();

  const entries = useMemo<PickerEntry[]>(() => {
    const agents = (agentsQuery.data ?? []).map((a) => buildEntry({ id: a.id, name: a.name, role: a.description || 'Agente', kind: 'agent' }));
    const agencies = (agenciesQuery.data ?? []).map((a) =>
      buildEntry({
        id: a.id,
        name: a.name,
        role: `${a.steps?.length ?? 0} agentes`,
        kind: 'agency',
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

  const triggerHeight = compact ? 28 : 32;
  const isLoading = agentsQuery.isLoading || agenciesQuery.isLoading;

  return (
    <div style={{ position: 'relative' }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="lk-btn"
        style={{ height: triggerHeight, padding: '0 10px', gap: 8 }}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={isLoading && entries.length === 0}
      >
        {selected ? (
          <>
            <div
              style={{
                width: 20,
                height: 20,
                borderRadius: 4,
                background: selected.color,
                color: '#fff',
                display: 'grid',
                placeItems: 'center',
                fontSize: 11,
                fontFamily: 'var(--lk-ff-mono)',
              }}
            >
              {selected.avatar}
            </div>
            <span style={{ fontWeight: 600 }}>{selected.name}</span>
            <Chip tone={selected.kind === 'agency' ? 'accent' : 'default'} style={{ fontSize: 10, height: 18 }}>
              {selected.kind === 'agency' ? 'agência' : 'agente'}
            </Chip>
          </>
        ) : (
          <span style={{ color: 'var(--lk-fg-3)' }}>{isLoading ? 'Carregando…' : 'Selecionar agente ou agência'}</span>
        )}
        <Icon name="Chev" size="sm" style={{ color: 'var(--lk-fg-3)' }} />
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
              width: 320,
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
                style={{ ...inputStyle, paddingLeft: 28, background: 'var(--lk-bg-2)' }}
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
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: 8,
                      borderRadius: 6,
                      border: 0,
                      background: active ? 'var(--lk-accent-soft)' : 'transparent',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <div
                      style={{
                        width: 26,
                        height: 26,
                        borderRadius: 5,
                        background: x.color,
                        color: '#fff',
                        display: 'grid',
                        placeItems: 'center',
                        fontSize: 13,
                        fontFamily: 'var(--lk-ff-mono)',
                        flexShrink: 0,
                      }}
                    >
                      {x.avatar}
                    </div>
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
                        {x.role}
                      </div>
                    </div>
                    <Chip tone={x.kind === 'agency' ? 'accent' : 'default'} style={{ fontSize: 9.5, height: 16 }}>
                      {x.kind}
                    </Chip>
                  </button>
                );
              })}
            </div>

            <div
              style={{
                borderTop: '1px solid var(--lk-divider)',
                padding: '6px 8px',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 10.5,
                color: 'var(--lk-fg-3)',
              }}
            >
              <Kbd>↑↓</Kbd> navegar
              <Kbd>↵</Kbd> selecionar
              <div style={{ flex: 1 }} />
              <button type="button" className="lk-btn lk-ghost lk-sm" style={{ height: 20, fontSize: 10.5 }}>
                <Icon name="Plus" size="sm" /> Novo
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
