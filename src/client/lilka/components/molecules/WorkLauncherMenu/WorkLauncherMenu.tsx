import { type CSSProperties, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { trpc } from '@/client/lilka/service';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { EntityIdentityBadge } from '../EntityIdentityBadge';
import { inputStyle } from '../inputStyle';

export type WorkLauncherMode = 'chat' | 'task';

export interface WorkLauncherMenuProps {
  onStartChat: (agent: AgentResponse) => void;
  onStartTask: (agency: AgencyResponse) => void;
  disabled?: boolean;
}

type LauncherEntry =
  | { kind: 'agent'; id: string; name: string; emoji?: string | null; description?: string | null; raw: AgentResponse }
  | { kind: 'agency'; id: string; name: string; emoji?: string | null; description?: string | null; steps: unknown[]; raw: AgencyResponse };

const panelStyle: CSSProperties = {
  position: 'absolute',
  top: 'calc(100% + 6px)',
  right: 0,
  width: 340,
  maxWidth: 'calc(100vw - 24px)',
  zIndex: 81,
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  boxShadow: 'var(--lk-sh-pop, var(--lk-sh-3))',
  padding: 8,
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
};

const modeButtonStyle: CSSProperties = {
  flex: 1,
  height: 30,
  borderRadius: 6,
  border: '1px solid var(--lk-border)',
  fontFamily: 'var(--lk-ff)',
  fontSize: 12,
  cursor: 'pointer',
};

export function WorkLauncherMenu({ onStartChat, onStartTask, disabled = false }: WorkLauncherMenuProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<WorkLauncherMode>('chat');
  const [query, setQuery] = useState('');
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();

  const normalizedQuery = query.trim().toLowerCase();
  const agents = useMemo<LauncherEntry[]>(() => {
    return ((agentsQuery.data ?? []) as AgentResponse[])
      .map((agent) => ({
        kind: 'agent' as const,
        id: readString(agent.id),
        name: readString(agent.name),
        emoji: readNullableString(agent.emoji),
        description: readNullableString(agent.description),
        raw: agent,
      }))
      .filter((agent) => matches(`${agent.name} ${agent.description ?? ''}`, normalizedQuery));
  }, [agentsQuery.data, normalizedQuery]);
  const agencies = useMemo<LauncherEntry[]>(() => {
    return ((agenciesQuery.data ?? []) as AgencyResponse[])
      .map((agency) => ({
        kind: 'agency' as const,
        id: readString(agency.id),
        name: readString(agency.name),
        emoji: readNullableString(agency.emoji),
        description: readNullableString(agency.description),
        steps: Array.isArray(agency.steps) ? agency.steps : [],
        raw: agency,
      }))
      .filter((agency) => matches(`${agency.name} ${agency.description ?? ''}`, normalizedQuery));
  }, [agenciesQuery.data, normalizedQuery]);
  const isLoading = mode === 'chat' ? agentsQuery.isLoading : agenciesQuery.isLoading;
  const entries = mode === 'chat' ? agents : agencies;

  return (
    <div style={{ position: 'relative' }}>
      <Button variant="primary" size="sm" onClick={() => setOpen((value) => !value)} disabled={disabled} aria-haspopup="menu" aria-expanded={open}>
        <Icon name="Plus" size="sm" /> Novo
      </Button>
      {open && (
        <>
          <button
            type="button"
            aria-label="Fechar menu Novo"
            onClick={() => setOpen(false)}
            style={{ position: 'fixed', inset: 0, zIndex: 80, border: 0, background: 'transparent', padding: 0, cursor: 'default' }}
          />
          <div role="menu" style={panelStyle}>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" style={modeStyle(mode === 'chat')} onClick={() => setMode('chat')}>
                <Icon name="Chat" size="sm" /> Chat
              </button>
              <button type="button" style={modeStyle(mode === 'task')} onClick={() => setMode('task')}>
                <Icon name="Agency" size="sm" /> Task
              </button>
            </div>
            <div style={{ position: 'relative' }}>
              <Icon name="Search" size="sm" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={mode === 'chat' ? 'Buscar agente' : 'Buscar agência'}
                style={{ ...inputStyle, paddingLeft: 28, background: 'var(--lk-bg-2)' }}
              />
            </div>
            <div style={{ maxHeight: 320, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
              {entries.map((entry) => (
                <button
                  type="button"
                  key={entry.id}
                  role="menuitem"
                  onClick={() => {
                    if (entry.kind === 'agent') onStartChat(entry.raw);
                    else onStartTask(entry.raw);
                    setOpen(false);
                    setQuery('');
                  }}
                  style={entryStyle}
                >
                  <EntityIdentityBadge kind={mode === 'chat' ? 'agent' : 'agency'} name={entry.name} emoji={entry.emoji} size="sm" />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 650, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {entry.name}
                    </div>
                    <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {entry.kind === 'agent' ? entry.description || 'Agente' : formatStepCount(entry.steps.length)}
                    </div>
                  </div>
                </button>
              ))}
              {entries.length === 0 && (
                <div style={{ padding: 14, textAlign: 'center', fontSize: 12, color: 'var(--lk-fg-3)' }}>
                  {isLoading ? 'Carregando...' : 'Nenhum resultado.'}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function formatStepCount(count: number): string {
  return count === 1 ? '1 etapa' : `${count} etapas`;
}

function matches(value: string, query: string): boolean {
  if (!query) return true;
  return value.toLowerCase().includes(query);
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function readNullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function modeStyle(active: boolean): CSSProperties {
  return {
    ...modeButtonStyle,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    background: active ? 'var(--lk-accent-soft)' : 'var(--lk-bg-2)',
    color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
    borderColor: active ? 'var(--lk-accent)' : 'var(--lk-border)',
    fontWeight: active ? 700 : 600,
  };
}

const entryStyle: CSSProperties = {
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: 9,
  borderRadius: 7,
  border: '1px solid transparent',
  background: 'transparent',
  color: 'inherit',
  cursor: 'pointer',
  textAlign: 'left',
  fontFamily: 'var(--lk-ff)',
};
