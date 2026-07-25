import { type CSSProperties, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { type ConversationKind, ConversationKindBadge } from '@/client/lilka/components/atoms/ConversationKindBadge';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConvItem } from '@/client/lilka/components/molecules/ConvItem';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { ActionMenu, type ActionMenuItem } from '@/client/lilka/features/chat/components/ActionMenu';
import type { ChatAction } from '@/client/lilka/features/chat/components/ChatActionsMenu';
import { isPlaceholderConversation } from '@/client/lilka/features/chat/conversationPresentation';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import type { ConversationListItemResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';

export type ConversationRowAction = Extract<ChatAction, 'share' | 'rename' | 'delete'>;

export interface ChatSidebarProps {
  conversations: ConversationListItemResponse[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNewConversation?: () => void;
  onConversationAction?: (conversationId: string, action: ConversationRowAction) => void;
  targetIdentity: TargetIdentityMap;
}

type TargetIdentityMap = Map<string, { name: string; emoji?: string | null }>;

type ConversationSection = {
  key: string;
  label: string;
  items: ConversationListItemResponse[];
};

type TypeFilterKey = 'all' | 'agent' | 'agency';

const TYPE_FILTERS: { key: TypeFilterKey; label: string }[] = [
  { key: 'all', label: 'Todos' },
  { key: 'agent', label: 'Agente' },
  { key: 'agency', label: 'Agência' },
];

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

const listStyle: CSSProperties = {
  padding: '6px 8px 10px',
  overflowY: 'auto',
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
};

const footerStyle: CSSProperties = {
  flexShrink: 0,
  borderTop: '1px solid var(--lk-border)',
  padding: 10,
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  background: 'var(--lk-bg-2)',
};

const searchRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
};

const typeFilterSelectStyle: CSSProperties = {
  ...inputStyle,
  width: 'auto',
  flexShrink: 0,
  paddingRight: 26,
  cursor: 'pointer',
};

function bucketConversations(conversations: ConversationListItemResponse[]): ConversationSection[] {
  const sections = new Map<string, ConversationSection>();
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const placeholders: ConversationListItemResponse[] = [];
  const activeConversations: ConversationListItemResponse[] = [];

  for (const conversation of conversations) {
    if (isPlaceholderConversation(conversation)) {
      placeholders.push(conversation);
      continue;
    }
    activeConversations.push(conversation);
  }

  for (const conversation of activeConversations) {
    const updatedAt = toDate(conversation.updatedAt);
    const updated = updatedAt.getTime();
    const section = getConversationSection(updatedAt, (now - updated) / dayMs);
    const current = sections.get(section.key) ?? { ...section, items: [] };
    current.items.push(conversation);
    sections.set(section.key, current);
  }

  const ordered = [...sections.values()];
  if (placeholders.length > 0) {
    ordered.unshift({ key: 'placeholders', label: 'Sem mensagens', items: placeholders });
  }
  return ordered;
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

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function conversationBadgeKind(conversation: ConversationListItemResponse): ConversationKind {
  return conversation.kind;
}

function getTargetLabel(conversation: ConversationListItemResponse, targetIdentity: TargetIdentityMap): string {
  return (
    targetIdentity.get(`${conversation.kind}:${conversation.targetId}`)?.name ??
    conversation.targetName ??
    (conversation.kind === 'agency' ? 'Agência' : 'Agente')
  );
}

function matchesTypeFilter(conversation: ConversationListItemResponse, filter: TypeFilterKey): boolean {
  switch (filter) {
    case 'agent':
      return conversation.kind === 'agent';
    case 'agency':
      return conversation.kind === 'agency';
    default:
      return true;
  }
}

function matchesConversationQuery(conversation: ConversationListItemResponse, targetIdentity: TargetIdentityMap, query: string): boolean {
  if (!query) return true;
  const target = getTargetLabel(conversation, targetIdentity);
  return `${conversation.title} ${target} ${conversation.kind}`.toLowerCase().includes(query);
}

const ROW_ACTION_ITEMS: ActionMenuItem<ConversationRowAction>[] = [
  { action: 'share', label: 'Compartilhar conversa' },
  { action: 'rename', label: 'Renomear conversa' },
  { action: 'delete', label: 'Deletar conversa', danger: true, separatorBefore: true },
];

function ConversationRowMenu({ visible, onAction }: { visible: boolean; onAction: (action: ConversationRowAction) => void }) {
  return (
    <ActionMenu
      items={ROW_ACTION_ITEMS}
      onAction={onAction}
      ariaLabel="Ações da conversa"
      trigger={(open, toggle) => (
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          aria-label="Mais ações da conversa"
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={(event) => {
            event.stopPropagation();
            toggle();
          }}
          style={{ opacity: visible || open ? 1 : 0, flexShrink: 0 }}
        >
          <Icon name="Dots" size="sm" />
        </Button>
      )}
    />
  );
}

function ConversationRow({
  conversation,
  activeId,
  onSelect,
  onConversationAction,
}: {
  conversation: ConversationListItemResponse;
  activeId: string | null;
  onSelect: (id: string) => void;
  onConversationAction?: (conversationId: string, action: ConversationRowAction) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const muted = isPlaceholderConversation(conversation);
  const isActive = conversation.id === activeId;

  return (
    <li
      style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
    >
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          padding: isActive ? '0 6px 0 0' : 0,
          borderRadius: isActive ? 7 : 0,
          background: isActive ? 'var(--lk-accent-soft)' : 'transparent',
          border: isActive ? '1px solid color-mix(in oklab, var(--lk-accent) 30%, var(--lk-border))' : '1px solid transparent',
        }}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <ConvItem
            id={conversation.id}
            title={conversation.title.trim() || 'Sem título'}
            kind={conversation.kind}
            muted={muted}
            active={isActive}
            onClick={() => onSelect(conversation.id)}
          />
        </div>
        {isActive && <ConversationKindBadge kind={conversationBadgeKind(conversation)} style={{ flexShrink: 0 }} />}
      </div>
      {!isActive && <ConversationKindBadge kind={conversationBadgeKind(conversation)} style={{ flexShrink: 0 }} />}
      {onConversationAction && <ConversationRowMenu visible={hovered} onAction={(action) => onConversationAction(conversation.id, action)} />}
    </li>
  );
}

export function ChatSidebar({ conversations, activeId, onSelect, onNewConversation, onConversationAction, targetIdentity }: ChatSidebarProps) {
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilterKey>('all');

  const filtered = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return conversations.filter((conversation) => {
      return matchesTypeFilter(conversation, typeFilter) && matchesConversationQuery(conversation, targetIdentity, normalizedQuery);
    });
  }, [conversations, query, typeFilter, targetIdentity]);

  const sections = useMemo(() => bucketConversations(filtered), [filtered]);

  return (
    <WorkspaceSidebar title="Chat" ariaLabel="Lista de conversas" hideHeader>
      <div style={listStyle} aria-live="polite">
        {sections.map((section, sectionIndex) => (
          <section key={section.key} aria-label={section.label}>
            <div style={{ ...sectionHeaderStyle, paddingTop: sectionIndex > 0 ? 14 : 8 }}>{section.label}</div>
            <ul style={{ display: 'flex', flexDirection: 'column', gap: 2, margin: 0, padding: 0, listStyle: 'none' }}>
              {section.items.map((conversation) => (
                <ConversationRow
                  key={conversation.id}
                  conversation={conversation}
                  activeId={activeId}
                  onSelect={onSelect}
                  onConversationAction={onConversationAction}
                />
              ))}
            </ul>
          </section>
        ))}
        {sections.length === 0 && (
          <div style={emptyStateStyle} role="status">
            {query || typeFilter !== 'all'
              ? 'Nenhuma conversa corresponde aos filtros atuais.'
              : 'Nenhuma conversa ainda. Crie uma conversa e escolha um agente ou agência para começar.'}
          </div>
        )}
      </div>

      <div style={footerStyle}>
        <div style={searchRowStyle}>
          <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
            <Icon name="Search" size="sm" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar por título ou destino"
              style={{ ...sidebarControlStyle, paddingLeft: 32 }}
              aria-label="Buscar conversas por título ou agente"
            />
          </div>
          <select
            value={typeFilter}
            onChange={(event) => setTypeFilter(event.target.value as TypeFilterKey)}
            style={typeFilterSelectStyle}
            aria-label="Filtrar conversas por tipo"
            title="Filtrar conversas por tipo"
          >
            {TYPE_FILTERS.map((option) => (
              <option key={option.key} value={option.key}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        {onNewConversation && (
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Icon name="Pencil" size="sm" />}
            onClick={onNewConversation}
            aria-label="Nova conversa"
            style={{ width: '100%', justifyContent: 'center' }}
          >
            Nova conversa
          </Button>
        )}
      </div>
    </WorkspaceSidebar>
  );
}
