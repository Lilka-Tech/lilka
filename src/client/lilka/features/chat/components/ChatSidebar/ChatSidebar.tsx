import { type CSSProperties, type ReactNode, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConvItem } from '@/client/lilka/components/molecules/ConvItem';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { ActionMenu, type ActionMenuItem } from '@/client/lilka/features/chat/components/ActionMenu';
import type { ChatAction } from '@/client/lilka/features/chat/components/ChatActionsMenu';
import { isPlaceholderConversation } from '@/client/lilka/features/chat/conversationPresentation';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import type { ConversationListItemResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';

export type ConversationRowAction =
  | Extract<ChatAction, 'share' | 'rename' | 'delete' | 'manage-agent' | 'inspect' | 'export-json' | 'export-md'>
  | 'archive'
  | 'unarchive';

export interface ActiveConversationMenuOptions {
  canManageAgent?: boolean;
  canInspect?: boolean;
}

export interface ChatSidebarProps {
  conversations: ConversationListItemResponse[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNewConversation?: () => void;
  onNewConversationInWorktree?: () => void;
  worktreeBasePicker?: ReactNode;
  worktreeCreationDisabled?: boolean;
  worktreeCreationDisabledReason?: string;
  onConversationAction?: (conversationId: string, action: ConversationRowAction) => void;
  activeConversationMenu?: ActiveConversationMenuOptions;
  targetIdentity: TargetIdentityMap;
  groupByAgent?: boolean;
  header?: ReactNode;
}

type TargetIdentityMap = Map<string, { name: string; emoji?: string | null }>;

type ConversationSection = {
  key: string;
  label: string;
  items: ConversationListItemResponse[];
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

function bucketConversationsByAgent(conversations: ConversationListItemResponse[], targetIdentity: TargetIdentityMap): ConversationSection[] {
  const sections = new Map<string, ConversationSection>();

  for (const conversation of conversations) {
    const targetKey = conversation.targetId ? `${conversation.kind}:${conversation.targetId}` : 'unassigned';
    const label = conversation.targetId ? getTargetLabel(conversation, targetIdentity) : 'Sem agente';
    const current = sections.get(targetKey) ?? { key: targetKey, label, items: [] };
    current.items.push(conversation);
    sections.set(targetKey, current);
  }

  return [...sections.values()]
    .map((section) => ({ ...section, items: [...section.items].sort((left, right) => toDate(right.updatedAt).getTime() - toDate(left.updatedAt).getTime()) }))
    .sort((left, right) => toDate(right.items[0]?.updatedAt ?? 0).getTime() - toDate(left.items[0]?.updatedAt ?? 0).getTime());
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

function getTargetLabel(conversation: ConversationListItemResponse, targetIdentity: TargetIdentityMap): string {
  return (
    targetIdentity.get(`${conversation.kind}:${conversation.targetId}`)?.name ??
    conversation.targetName ??
    (conversation.kind === 'agency' ? 'Agência' : 'Agente')
  );
}

function matchesConversationQuery(conversation: ConversationListItemResponse, targetIdentity: TargetIdentityMap, query: string): boolean {
  if (!query) return true;
  const target = getTargetLabel(conversation, targetIdentity);
  return `${conversation.title} ${target}`.toLowerCase().includes(query);
}

/**
 * Returns a branch label when a conversation runs in one or more Lilka-managed
 * worktrees, so the sidebar row can show a worktree indicator. Joins distinct
 * branch names across repositories (multi-repo isolated workspaces). Returns
 * null for conversations that use the current (non-isolated) workspace.
 */
export function conversationWorktreeBranch(conversation: ConversationListItemResponse): string | null {
  const managed = conversation.workspaceSelection?.members.filter((member) => member.managed && member.branch?.trim()) ?? [];
  if (managed.length === 0) return null;
  const branches = [...new Set(managed.map((member) => member.branch))];
  return branches.join(', ');
}

function rowActionItems(
  conversation: ConversationListItemResponse,
  activeId: string | null,
  activeConversationMenu?: ActiveConversationMenuOptions,
): ActionMenuItem<ConversationRowAction>[] {
  const lifecycleItems: ActionMenuItem<ConversationRowAction>[] = [
    { action: conversation.archived ? 'unarchive' : 'archive', label: conversation.archived ? 'Desarquivar conversa' : 'Arquivar conversa' },
    { action: 'share', label: 'Compartilhar conversa' },
    { action: 'rename', label: 'Renomear conversa' },
    { action: 'delete', label: 'Deletar conversa', danger: true, separatorBefore: true },
  ];

  if (conversation.id !== activeId || !activeConversationMenu) return lifecycleItems;

  const activeItems: ActionMenuItem<ConversationRowAction>[] = [
    ...(activeConversationMenu.canManageAgent ? [{ action: 'manage-agent' as const, label: 'Gerenciar agente' }] : []),
    ...(activeConversationMenu.canInspect ? [{ action: 'inspect' as const, label: 'Ver atividade' }] : []),
    { action: 'export-json', label: 'Exportar JSON', separatorBefore: activeConversationMenu.canManageAgent || activeConversationMenu.canInspect },
    { action: 'export-md', label: 'Exportar markdown' },
  ];

  return [...activeItems, ...lifecycleItems.map((item, index) => (index === 0 ? { ...item, separatorBefore: true } : item))];
}

function ConversationRowMenu({
  conversation,
  activeId,
  activeConversationMenu,
  visible,
  onAction,
}: {
  conversation: ConversationListItemResponse;
  activeId: string | null;
  activeConversationMenu?: ActiveConversationMenuOptions;
  visible: boolean;
  onAction: (action: ConversationRowAction) => void;
}) {
  return (
    <ActionMenu
      items={rowActionItems(conversation, activeId, activeConversationMenu)}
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
  activeConversationMenu,
  onSelect,
  onConversationAction,
}: {
  conversation: ConversationListItemResponse;
  activeId: string | null;
  activeConversationMenu?: ActiveConversationMenuOptions;
  onSelect: (id: string) => void;
  onConversationAction?: (conversationId: string, action: ConversationRowAction) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const muted = isPlaceholderConversation(conversation);
  const isActive = conversation.id === activeId;
  const worktreeBranch = conversationWorktreeBranch(conversation);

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
            worktreeBranch={worktreeBranch}
            onClick={() => onSelect(conversation.id)}
          />
        </div>
      </div>
      {onConversationAction && (
        <ConversationRowMenu
          conversation={conversation}
          activeId={activeId}
          activeConversationMenu={activeConversationMenu}
          visible={hovered}
          onAction={(action) => onConversationAction(conversation.id, action)}
        />
      )}
    </li>
  );
}

export function ChatSidebar({
  conversations,
  activeId,
  onSelect,
  onNewConversation,
  onNewConversationInWorktree,
  worktreeBasePicker,
  worktreeCreationDisabled = false,
  worktreeCreationDisabledReason,
  onConversationAction,
  activeConversationMenu,
  targetIdentity,
  groupByAgent = false,
  header,
}: ChatSidebarProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return conversations.filter((conversation) => matchesConversationQuery(conversation, targetIdentity, normalizedQuery));
  }, [conversations, query, targetIdentity]);

  const sections = useMemo(
    () => (groupByAgent ? bucketConversationsByAgent(filtered, targetIdentity) : bucketConversations(filtered)),
    [filtered, groupByAgent, targetIdentity],
  );

  return (
    <WorkspaceSidebar title="Chat" ariaLabel="Lista de conversas" hideHeader>
      {header ? <div style={{ flexShrink: 0, padding: '10px 10px 4px' }}>{header}</div> : null}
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
                  activeConversationMenu={activeConversationMenu}
                  onSelect={onSelect}
                  onConversationAction={onConversationAction}
                />
              ))}
            </ul>
          </section>
        ))}
        {sections.length === 0 && (
          <div style={emptyStateStyle} role="status">
            {query ? 'Nenhuma conversa corresponde à busca.' : 'Nenhuma conversa ainda. Crie uma conversa com um agente para começar.'}
          </div>
        )}
      </div>

      <div style={footerStyle}>
        <div style={{ position: 'relative' }}>
          <Icon name="Search" size="sm" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar por título ou destino"
            style={{ ...sidebarControlStyle, paddingLeft: 32, width: '100%', boxSizing: 'border-box' }}
            aria-label="Buscar conversas por título ou agente"
          />
        </div>

        {onNewConversation && (
          <NewConversationButton
            onCurrent={onNewConversation}
            onWorktree={onNewConversationInWorktree}
            worktreeBasePicker={worktreeBasePicker}
            worktreeCreationDisabled={worktreeCreationDisabled}
            worktreeCreationDisabledReason={worktreeCreationDisabledReason}
          />
        )}
      </div>
    </WorkspaceSidebar>
  );
}

function NewConversationButton({
  onCurrent,
  onWorktree,
  worktreeBasePicker,
  worktreeCreationDisabled = false,
  worktreeCreationDisabledReason,
}: {
  onCurrent: () => void;
  onWorktree?: () => void;
  worktreeBasePicker?: ReactNode;
  worktreeCreationDisabled?: boolean;
  worktreeCreationDisabledReason?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [worktreeMenuOpen, setWorktreeMenuOpen] = useState(false);
  const canChooseWorkspace = Boolean(onWorktree && worktreeBasePicker);

  if (!canChooseWorkspace) {
    return (
      <Button
        variant="primary"
        size="sm"
        leftIcon={<Icon name="Pencil" size="sm" />}
        onClick={onCurrent}
        aria-label="Nova conversa"
        style={{ width: '100%', justifyContent: 'center' }}
      >
        Nova conversa
      </Button>
    );
  }

  return (
    <fieldset
      aria-label="Criar nova conversa"
      style={{ position: 'relative', minWidth: 0, margin: 0, padding: 0, border: 0 }}
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => {
        setExpanded(false);
        setWorktreeMenuOpen(false);
      }}
      onFocusCapture={() => setExpanded(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setExpanded(false);
          setWorktreeMenuOpen(false);
        }
      }}
    >
      {!expanded ? (
        <Button
          variant="primary"
          size="sm"
          leftIcon={<Icon name="Pencil" size="sm" />}
          onClick={onCurrent}
          aria-label="Nova conversa"
          style={{ width: '100%', justifyContent: 'center' }}
        >
          Nova conversa
        </Button>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', width: '100%' }}>
          <button
            type="button"
            onClick={onCurrent}
            aria-label="Nova conversa no workspace atual"
            style={{ ...newConversationSegmentStyle, borderRadius: '6px 0 0 6px' }}
          >
            <Icon name="Folder" size="sm" />
            Atual
          </button>
          <button
            type="button"
            onClick={() => setWorktreeMenuOpen((open) => !open)}
            aria-label="Nova conversa em uma worktree"
            aria-haspopup="menu"
            aria-expanded={worktreeMenuOpen}
            style={{
              ...newConversationSegmentStyle,
              borderLeft: '1px solid color-mix(in srgb, var(--lk-accent-contrast) 25%, transparent)',
              borderRadius: '0 6px 6px 0',
            }}
          >
            <Icon name="Git" size="sm" />
            Worktree
            <Icon name="Chev" size="sm" />
          </button>
        </div>
      )}
      {worktreeMenuOpen ? (
        <div
          role="menu"
          aria-label="Selecionar base da nova worktree"
          style={{
            position: 'absolute',
            left: 0,
            width: 'min(380px, calc(100vw - 24px))',
            bottom: 'calc(100% + 6px)',
            zIndex: 30,
            padding: 12,
            border: '1px solid var(--lk-border)',
            borderRadius: 10,
            background: 'var(--lk-panel)',
            boxShadow: 'var(--lk-sh-3)',
            display: 'grid',
            gap: 10,
          }}
        >
          <div style={{ display: 'grid', gap: 2 }}>
            <strong style={{ color: 'var(--lk-fg)', fontSize: 12.5 }}>Nova conversa isolada</strong>
            <span style={{ color: 'var(--lk-fg-3)', fontSize: 10.5, lineHeight: 1.35 }}>Escolha a branch usada como base da worktree.</span>
          </div>
          {worktreeBasePicker}
          <Button
            variant="primary"
            size="sm"
            onClick={onWorktree}
            disabled={worktreeCreationDisabled}
            title={worktreeCreationDisabled ? worktreeCreationDisabledReason : undefined}
            aria-describedby={worktreeCreationDisabled && worktreeCreationDisabledReason ? 'lk-worktree-create-reason' : undefined}
            style={{ width: '100%', justifyContent: 'center' }}
          >
            Criar em worktree
          </Button>
          {worktreeCreationDisabled && worktreeCreationDisabledReason ? (
            <span id="lk-worktree-create-reason" role="alert" style={{ color: 'var(--lk-err)', fontSize: 10.5, lineHeight: 1.35 }}>
              {worktreeCreationDisabledReason}
            </span>
          ) : null}
        </div>
      ) : null}
    </fieldset>
  );
}

const newConversationSegmentStyle: CSSProperties = {
  height: 32,
  padding: '0 8px',
  border: 0,
  color: 'var(--lk-accent-contrast)',
  background: 'var(--lk-accent)',
  fontSize: 11.5,
  fontWeight: 650,
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 5,
};
