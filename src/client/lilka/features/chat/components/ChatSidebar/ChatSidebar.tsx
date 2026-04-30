import { type CSSProperties, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { AgentAgencyPicker, type AgentAgencyPickerValue } from '@/client/lilka/components/molecules/AgentAgencyPicker';
import { ConvItem } from '@/client/lilka/components/molecules/ConvItem';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import { trpc } from '@/client/lilka/service';
import type { ConversationListItemResponse } from '@/server/lilka/conversations/inbound/response-dtos/conversation.response-dto';

export interface ChatSidebarProps {
  conversations: ConversationListItemResponse[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNewChat: (args: { kind: 'agent' | 'agency'; targetId: string; title?: string }) => void | Promise<void>;
}

const sectionHeaderStyle: CSSProperties = {
  fontSize: 10,
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  color: 'var(--lk-fg-4)',
  fontWeight: 600,
  padding: '6px 8px',
};

/** Buckets conversations by date relative to `now`. */
function bucketConversations(conversations: ConversationListItemResponse[]): {
  today: ConversationListItemResponse[];
  week: ConversationListItemResponse[];
  older: ConversationListItemResponse[];
} {
  const today: ConversationListItemResponse[] = [];
  const week: ConversationListItemResponse[] = [];
  const older: ConversationListItemResponse[] = [];

  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  for (const c of conversations) {
    const updated = new Date(c.updatedAt).getTime();
    const diffDays = (now - updated) / dayMs;
    if (diffDays < 1) {
      today.push(c);
    } else if (diffDays < 7) {
      week.push(c);
    } else {
      older.push(c);
    }
  }

  return { today, week, older };
}

function formatWhen(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours}h`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'ontem';
  if (days < 7) return `há ${days} dias`;
  return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
}

/**
 * ChatSidebar — collapsible conversation list with search, sections (Hoje /
 * Últimos 7 dias / Anteriores) and a "Nova conversa" CTA that opens the
 * shared `AgentAgencyPicker` to choose the target before creating.
 * Mirrors mock `chat-mode.jsx:20-41`.
 */
export function ChatSidebar({ conversations, activeId, onSelect, onNewChat }: ChatSidebarProps) {
  const [query, setQuery] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerValue, setPickerValue] = useState<AgentAgencyPickerValue | null>(null);
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();
  const targetIdentity = useMemo(() => {
    const map = new Map<string, { name: string; emoji?: string | null }>();
    for (const agent of agentsQuery.data ?? []) map.set(`agent:${agent.id}`, { name: agent.name, emoji: agent.emoji });
    for (const agency of agenciesQuery.data ?? []) map.set(`agency:${agency.id}`, { name: agency.name, emoji: agency.emoji });
    return map;
  }, [agenciesQuery.data, agentsQuery.data]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => c.title.toLowerCase().includes(q));
  }, [conversations, query]);

  const { today, week, older } = useMemo(() => bucketConversations(filtered), [filtered]);

  const handlePickerChange = (next: AgentAgencyPickerValue) => {
    setPickerValue(next);
    setPickerOpen(false);
    onNewChat({ kind: next.kind, targetId: next.id, title: 'Nova conversa' });
  };

  return (
    <WorkspaceSidebar title="Chat" icon="Chat" ariaLabel="Lista de conversas">
      <div style={{ padding: 10, display: 'flex', gap: 6, alignItems: 'center' }}>
        <div style={{ flex: 1, position: 'relative' }}>
          <Button variant="primary" size="sm" onClick={() => setPickerOpen((o) => !o)} style={{ width: '100%', justifyContent: 'center' }}>
            <Icon name="Plus" size="sm" /> Nova conversa
          </Button>
          {pickerOpen && (
            <div style={{ position: 'absolute', top: 'calc(100% + 6px)', left: 0, zIndex: 90 }}>
              <AgentAgencyPicker value={pickerValue} onChange={handlePickerChange} compact />
            </div>
          )}
        </div>
      </div>

      <div style={{ padding: '0 10px', marginBottom: 6 }}>
        <div style={{ position: 'relative' }}>
          <Icon name="Search" size="sm" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar…"
            style={{ ...inputStyle, paddingLeft: 28 }}
            aria-label="Buscar conversas"
          />
        </div>
      </div>

      <div style={{ padding: '6px 8px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
        {today.length > 0 && (
          <>
            <div style={sectionHeaderStyle}>Hoje</div>
            {today.map((c) => (
              <ConvItem
                key={c.id}
                id={c.id}
                title={c.title}
                agentOrAgencyName={targetIdentity.get(`${c.kind}:${c.targetId}`)?.name ?? c.targetName ?? (c.kind === 'agency' ? 'Agência' : 'Agente')}
                emoji={targetIdentity.get(`${c.kind}:${c.targetId}`)?.emoji}
                when={formatWhen(c.updatedAt)}
                kind={c.kind}
                active={c.id === activeId}
                onClick={() => onSelect(c.id)}
              />
            ))}
          </>
        )}
        {week.length > 0 && (
          <>
            <div style={{ ...sectionHeaderStyle, padding: '10px 8px 6px' }}>Últimos 7 dias</div>
            {week.map((c) => (
              <ConvItem
                key={c.id}
                id={c.id}
                title={c.title}
                agentOrAgencyName={targetIdentity.get(`${c.kind}:${c.targetId}`)?.name ?? c.targetName ?? (c.kind === 'agency' ? 'Agência' : 'Agente')}
                emoji={targetIdentity.get(`${c.kind}:${c.targetId}`)?.emoji}
                when={formatWhen(c.updatedAt)}
                kind={c.kind}
                active={c.id === activeId}
                onClick={() => onSelect(c.id)}
              />
            ))}
          </>
        )}
        {older.length > 0 && (
          <>
            <div style={{ ...sectionHeaderStyle, padding: '10px 8px 6px' }}>Anteriores</div>
            {older.map((c) => (
              <ConvItem
                key={c.id}
                id={c.id}
                title={c.title}
                agentOrAgencyName={targetIdentity.get(`${c.kind}:${c.targetId}`)?.name ?? c.targetName ?? (c.kind === 'agency' ? 'Agência' : 'Agente')}
                emoji={targetIdentity.get(`${c.kind}:${c.targetId}`)?.emoji}
                when={formatWhen(c.updatedAt)}
                kind={c.kind}
                active={c.id === activeId}
                onClick={() => onSelect(c.id)}
              />
            ))}
          </>
        )}
        {filtered.length === 0 && (
          <div style={{ padding: 16, fontSize: 11.5, color: 'var(--lk-fg-3)', textAlign: 'center' }}>
            {query ? 'Nenhuma conversa encontrada.' : 'Nenhuma conversa ainda.'}
          </div>
        )}
      </div>
    </WorkspaceSidebar>
  );
}
