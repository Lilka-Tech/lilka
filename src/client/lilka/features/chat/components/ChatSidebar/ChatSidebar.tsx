import { type CSSProperties, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { ConversationKindBadge } from '@/client/lilka/components/atoms/ConversationKindBadge';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConvItem } from '@/client/lilka/components/molecules/ConvItem';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import type { ConversationListItemResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';

export interface ChatSidebarProps {
  conversations: ConversationListItemResponse[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  targetIdentity: TargetIdentityMap;
}

type TargetIdentityMap = Map<string, { name: string; icon?: string | null; image?: string | null; }>;

type ConversationSection = {
  key: string;
  label: string;
  items: ConversationListItemResponse[];
};

type TargetFilterOption = {
  key: string;
  label: string;
  kind: ConversationListItemResponse['kind'];
};

const sectionHeaderStyle: CSSProperties = {
  fontSize: 11.5,
  color: 'var(--lk-fg-3)',
  fontWeight: 600,
  padding: '8px 8px 6px',
};

const sidebarControlStyle: CSSProperties = {
  ...inputStyle,
  fontSize: 12,
};

const emptyStateStyle: CSSProperties = {
  padding: '18px 14px',
  fontSize: 12,
  lineHeight: 1.45,
  color: 'var(--lk-fg-3)',
  textAlign: 'center',
  overflowWrap: 'anywhere',
};

function bucketConversations(conversations: ConversationListItemResponse[]): ConversationSection[] {
  const sections = new Map<string, ConversationSection>();
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  for (const conversation of conversations) {
    const updatedAt = toDate(conversation.updatedAt);
    const updated = updatedAt.getTime();
    const section = getConversationSection(updatedAt, (now - updated) / dayMs);
    const current = sections.get(section.key) ?? { ...section, items: [] };
    current.items.push(conversation);
    sections.set(section.key, current);
  }

  return [...sections.values()];
}

function getConversationSection(date: Date, diffDays: number): Omit<ConversationSection, 'items'> {
  if (diffDays < 1) return { key: 'today', label: 'Hoje' };
  if (diffDays < 2) return { key: 'yesterday', label: 'Ontem' };
  if (diffDays < 7) return { key: 'week', label: '7 dias anteriores' };
  if (diffDays < 30) return { key: 'month', label: '30 dias anteriores' };

  const month = date.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return {
    key: `${date.getFullYear()}-${date.getMonth()}`,
    label: month.charAt(0).toUpperCase() + month.slice(1),
  };
}

function formatWhen(value: Date | string): string {
  const date = toDate(value);
  if (Number.isNaN(date.getTime())) return 'sem data';
  const diffMs = Date.now() - date.getTime();
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours}h`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'ontem';
  if (days < 7) return `há ${days} dias`;
  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
}

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function getTargetLabel(conversation: ConversationListItemResponse, targetIdentity: TargetIdentityMap): string {
  return (
    targetIdentity.get(`${conversation.kind}:${conversation.targetId}`)?.name ??
    conversation.targetName ??
    (conversation.kind === 'agency' ? 'Agência' : 'Agente')
  );
}

function getTargetFilterKey(conversation: ConversationListItemResponse): string {
  return conversation.targetId ? `${conversation.kind}:${conversation.targetId}` : '';
}

// biome-ignore lint/suspicious/noShadowRestructuringInBinding: Matches existing function signature
function matchesConversationQuery(conversation: ConversationListItemResponse, targetIdentity: TargetIdentityMap, query: string): boolean {
  if (!query) return true;
  const target = getTargetLabel(conversation, targetIdentity);
  return `${conversation.title} ${target} ${conversation.kind}`.toLowerCase().includes(query);
}

function buildTargetOptions(conversations: ConversationListItemResponse[], targetIdentity: TargetIdentityMap): TargetFilterOption[] {
  const seen = new Set<string>();
  const options: TargetFilterOption[] = [];
  for (const conversation of conversations) {
    const key = getTargetFilterKey(conversation);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    options.push({
      key,
      label: getTargetLabel(conversation, targetIdentity),
      kind: conversation.kind,
    });
  }
  return options.sort((left, right) => {
    const kindOrder = left.kind.localeCompare(right.kind);
    if (kindOrder !== 0) return kindOrder;
    return left.label.localeCompare(right.label, 'pt-BR', { sensitivity: 'base', numeric: true });
  });
}

function renderConversationRow(
  conversation: ConversationListItemResponse,
  activeId: string | null,
  targetIdentity: TargetIdentityMap,
  onSelect: (id: string) => void,
) {
  const target = getTargetLabel(conversation, targetIdentity);
  return (
    <li key={conversation.id} style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <ConvItem
          id={conversation.id}
          title={conversation.title.trim() || 'Sem título'}
          agentOrAgencyName={target}
          icon={targetIdentity.get(`${conversation.kind}:${conversation.targetId}`)?.icon}
          image={targetIdentity.get(`${conversation.kind}:${conversation.targetId}`)?.image}
          when={formatWhen(conversation.updatedAt)}
          kind={conversation.kind}
          active={conversation.id === activeId}
          onClick={() => onSelect(conversation.id)}
        />
      </div>
      <ConversationKindBadge kind={conversation.kind} style={{ flexShrink: 0, marginRight: 4 }} />
    </li>
  );
}

export function ChatSidebar({ conversations, activeId, onSelect, onNewChat, targetIdentity }: ChatSidebarProps) {
  const [query, setQuery] = useState('');
  const [targetFilter, setTargetFilter] = useState('all');

  const filtered = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return conversations.filter((conversation) => {
      const matchesTarget = targetFilter === 'all' || getTargetFilterKey(conversation) === targetFilter;
      return matchesTarget && matchesConversationQuery(conversation, targetIdentity, normalizedQuery);
    });
  }, [conversations, query, targetFilter, targetIdentity]);

  const sections = useMemo(() => bucketConversations(filtered), [filtered]);
  const targetOptions = useMemo(() => buildTargetOptions(conversations, targetIdentity), [conversations, targetIdentity]);

  return (
    <WorkspaceSidebar
      title="Chat"
      icon="Chat"
      ariaLabel="Lista de conversas"
      headerAccessory={
        <Button variant="ghost" size="sm" iconOnly onClick={onNewChat} aria-label="Nova conversa" style={{ height: 28, width: 28 }}>
          <Icon name="Plus" size="sm" />
        </Button>
      }
    >
      <div style={{ padding: '10px 10px 6px' }}>
        <div style={{ position: 'relative' }}>
          <Icon name="Search" size="sm" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar por título ou destino"
            style={{ ...sidebarControlStyle, paddingLeft: 32 }}
            aria-label="Buscar conversas por título ou agente"
          />
        </div>
      </div>

      {targetOptions.length > 0 && (
        <div style={{ padding: '0 10px 8px' }}>
          <select
            value={targetFilter}
            onChange={(event) => setTargetFilter(event.target.value)}
            style={sidebarControlStyle}
            aria-label="Filtrar por agente ou agência"
          >
            <option value="all">Todos os agentes e agências</option>
            <optgroup label="Agentes">
              {targetOptions
                .filter((option) => option.kind === 'agent')
                .map((option) => (
                  <option key={option.key} value={option.key}>
                    {option.label}
                  </option>
                ))}
            </optgroup>
            <optgroup label="Agências">
              {targetOptions
                .filter((option) => option.kind === 'agency')
                .map((option) => (
                  <option key={option.key} value={option.key}>
                    {option.label}
                  </option>
                ))}
            </optgroup>
          </select>
        </div>
      )}

      <div style={{ padding: '6px 8px 10px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }} aria-live="polite">
        {sections.map((section, sectionIndex) => (
          <section key={section.key} aria-label={section.label}>
            <div style={{ ...sectionHeaderStyle, paddingTop: sectionIndex > 0 ? 14 : 8 }}>{section.label}</div>
            <ul style={{ display: 'flex', flexDirection: 'column', gap: 2, margin: 0, padding: 0, listStyle: 'none' }}>
              {section.items.map((conversation) => renderConversationRow(conversation, activeId, targetIdentity, onSelect))}
            </ul>
          </section>
        ))}
        {sections.length === 0 && (
          <div style={emptyStateStyle} role="status">
            {query || targetFilter !== 'all'
              ? 'Nenhuma conversa corresponde aos filtros atuais.'
              : 'Nenhuma conversa ainda. Crie uma conversa e escolha um agente ou agência para começar.'}
          </div>
        )}
      </div>
    </WorkspaceSidebar>
  );
}
