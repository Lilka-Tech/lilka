import { type CSSProperties, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { ConversationKindBadge } from '@/client/lilka/components/atoms/ConversationKindBadge';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConvItem } from '@/client/lilka/components/molecules/ConvItem';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { type SidebarView, SidebarViewToggle } from '@/client/lilka/components/molecules/SidebarViewToggle';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import { trpc } from '@/client/lilka/service';
import type { ConversationListItemResponse } from '@/server/lilka/conversations/inbound/response-dtos/conversation.response-dto';

export interface ChatSidebarProps {
  conversations: ConversationListItemResponse[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  sidebarView: SidebarView;
  onSidebarViewChange: (view: SidebarView) => void;
  activeProjectId?: string | null;
  onClearProject?: () => void;
  viewCounts?: Partial<Record<SidebarView, number>>;
}

type TargetIdentityMap = Map<string, { name: string; emoji?: string | null }>;

type ConversationSection = {
  key: string;
  label: string;
  items: ConversationListItemResponse[];
};

const sectionHeaderStyle: CSSProperties = {
  fontSize: 10,
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  color: 'var(--lk-fg-4)',
  fontWeight: 600,
  padding: '6px 8px',
};

function bucketConversations(conversations: ConversationListItemResponse[]): ConversationSection[] {
  const sections = new Map<string, ConversationSection>();
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  for (const conversation of conversations) {
    const updated = new Date(conversation.updatedAt).getTime();
    const section = getConversationSection(conversation.updatedAt, (now - updated) / dayMs);
    const current = sections.get(section.key) ?? { ...section, items: [] };
    current.items.push(conversation);
    sections.set(section.key, current);
  }

  return [...sections.values()];
}

function getConversationSection(iso: string, diffDays: number): Omit<ConversationSection, 'items'> {
  if (diffDays < 1) return { key: 'today', label: 'Hoje' };
  if (diffDays < 2) return { key: 'yesterday', label: 'Ontem' };
  if (diffDays < 7) return { key: 'week', label: '7 dias anteriores' };
  if (diffDays < 30) return { key: 'month', label: '30 dias anteriores' };

  const date = new Date(iso);
  const month = date.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return {
    key: `${date.getFullYear()}-${date.getMonth()}`,
    label: month.charAt(0).toUpperCase() + month.slice(1),
  };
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

function getTargetLabel(conversation: ConversationListItemResponse, targetIdentity: TargetIdentityMap): string {
  return (
    targetIdentity.get(`${conversation.kind}:${conversation.targetId}`)?.name ??
    conversation.targetName ??
    (conversation.kind === 'agency' ? 'Agencia' : 'Agente')
  );
}

function matchesConversationQuery(conversation: ConversationListItemResponse, targetIdentity: TargetIdentityMap, query: string): boolean {
  if (!query) return true;
  const target = getTargetLabel(conversation, targetIdentity);
  return `${conversation.title} ${target}`.toLowerCase().includes(query);
}

function renderConversationRow(
  conversation: ConversationListItemResponse,
  activeId: string | null,
  targetIdentity: TargetIdentityMap,
  onSelect: (id: string) => void,
) {
  const target = getTargetLabel(conversation, targetIdentity);
  return (
    <div key={conversation.id} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <ConvItem
          id={conversation.id}
          title={conversation.title.trim() || 'Sem titulo'}
          agentOrAgencyName={target}
          emoji={targetIdentity.get(`${conversation.kind}:${conversation.targetId}`)?.emoji}
          when={formatWhen(conversation.updatedAt)}
          kind={conversation.kind}
          active={conversation.id === activeId}
          onClick={() => onSelect(conversation.id)}
        />
      </div>
      <ConversationKindBadge kind={conversation.kind} style={{ flexShrink: 0, marginRight: 4 }} />
    </div>
  );
}

export function ChatSidebar({
  conversations,
  activeId,
  onSelect,
  onNewChat,
  sidebarView,
  onSidebarViewChange,
  activeProjectId,
  onClearProject,
  viewCounts,
}: ChatSidebarProps) {
  const [query, setQuery] = useState('');

  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();
  const targetIdentity = useMemo(() => {
    const map = new Map<string, { name: string; emoji?: string | null }>();
    for (const agent of agentsQuery.data ?? []) map.set(`agent:${agent.id}`, { name: agent.name, emoji: agent.emoji });
    for (const agency of agenciesQuery.data ?? []) map.set(`agency:${agency.id}`, { name: agency.name, emoji: agency.emoji });
    return map;
  }, [agenciesQuery.data, agentsQuery.data]);

  const filtered = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return conversations.filter((conversation) => matchesConversationQuery(conversation, targetIdentity, normalizedQuery));
  }, [conversations, query, targetIdentity]);

  const sections = useMemo(() => bucketConversations(filtered), [filtered]);

  return (
    <WorkspaceSidebar title="Chat" icon="Chat" ariaLabel="Lista de conversas">
      <div style={{ padding: '10px 10px 0' }}>
        <SidebarViewToggle view={sidebarView} onChange={onSidebarViewChange} counts={viewCounts} />
      </div>

      <div style={{ padding: 10, display: 'flex', gap: 6, alignItems: 'center' }}>
        <Button variant="primary" size="sm" onClick={onNewChat} style={{ flex: 1, justifyContent: 'center', minWidth: 0 }}>
          <Icon name="Plus" size="sm" /> Nova conversa
        </Button>
      </div>

      <div style={{ padding: '0 10px', marginBottom: 6 }}>
        <div style={{ position: 'relative' }}>
          <Icon name="Search" size="sm" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar conversas"
            style={{ ...inputStyle, paddingLeft: 28 }}
            aria-label="Buscar conversas"
          />
        </div>
      </div>

      {activeProjectId && onClearProject && (
        <div style={{ padding: '4px 10px', marginBottom: 4, display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--lk-accent)' }}>
          <Icon name="Folder" size="sm" />
          <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Filtrando por projeto</span>
          <button
            type="button"
            onClick={onClearProject}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--lk-fg-3)',
              fontSize: 11,
              padding: '2px 4px',
              borderRadius: 4,
              fontFamily: 'var(--lk-ff)',
            }}
            aria-label="Limpar filtro de projeto"
          >
            x
          </button>
        </div>
      )}

      <div style={{ padding: '6px 8px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
        {sections.map((section, sectionIndex) => (
          <div key={section.key}>
            <div style={{ ...sectionHeaderStyle, padding: sectionIndex > 0 ? '12px 8px 6px' : '6px 8px' }}>{section.label}</div>
            {section.items.map((conversation) => renderConversationRow(conversation, activeId, targetIdentity, onSelect))}
          </div>
        ))}
        {sections.length === 0 && (
          <div style={{ padding: 16, fontSize: 11.5, color: 'var(--lk-fg-3)', textAlign: 'center' }}>
            {query ? 'Nenhuma conversa encontrada.' : 'Nenhuma conversa ainda.'}
          </div>
        )}
      </div>
    </WorkspaceSidebar>
  );
}
