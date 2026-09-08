import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  generatingConversationIds?: ReadonlySet<string>;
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
  archived?: boolean;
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
    ordered.unshift({
      key: 'placeholders',
      label: 'Sem mensagens',
      items: placeholders,
    });
  }
  return ordered;
}

function bucketConversationsByAgent(conversations: ConversationListItemResponse[], targetIdentity: TargetIdentityMap): ConversationSection[] {
  const sections = new Map<string, ConversationSection>();

  for (const conversation of conversations) {
    const targetKey = conversation.targetId ? `${conversation.kind}:${conversation.targetId}` : 'unassigned';
    const label = conversation.targetId ? getTargetLabel(conversation, targetIdentity) : 'Sem agente';
    const current = sections.get(targetKey) ?? {
      key: targetKey,
      label,
      items: [],
    };
    current.items.push(conversation);
    sections.set(targetKey, current);
  }

  return [...sections.values()]
    .map((section) => ({
      ...section,
      items: [...section.items].sort((left, right) => toDate(right.updatedAt).getTime() - toDate(left.updatedAt).getTime()),
    }))
    .sort((left, right) => toDate(right.items[0]?.updatedAt ?? 0).getTime() - toDate(left.items[0]?.updatedAt ?? 0).getTime());
}

function getConversationSection(date: Date, diffDays: number): Omit<ConversationSection, 'items'> {
  if (diffDays < 1) return { key: 'today', label: 'Hoje' };
  if (diffDays < 2) return { key: 'yesterday', label: 'Ontem' };
  if (diffDays < 7) return { key: 'week', label: '7 dias anteriores' };
  if (diffDays < 30) return { key: 'month', label: '30 dias anteriores' };

  const month = date.toLocaleDateString('pt-BR', {
    month: 'long',
    year: 'numeric',
  });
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
    {
      action: conversation.archived ? 'unarchive' : 'archive',
      label: conversation.archived ? 'Desarquivar conversa' : 'Arquivar conversa',
    },
    { action: 'share', label: 'Compartilhar conversa' },
    { action: 'rename', label: 'Renomear conversa' },
    {
      action: 'delete',
      label: 'Deletar conversa',
      danger: true,
      separatorBefore: true,
    },
  ];

  if (conversation.id !== activeId || !activeConversationMenu) return lifecycleItems;

  const activeItems: ActionMenuItem<ConversationRowAction>[] = [
    ...(activeConversationMenu.canManageAgent
      ? [
          {
            action: 'manage-agent' as const,
            label: 'Gerenciar agente',
            description: 'Editar o agente no projeto',
          },
        ]
      : []),
    ...(activeConversationMenu.canInspect
      ? [
          {
            action: 'inspect' as const,
            label: 'Ver atividade',
            description: 'Inspecionar esta conversa sem executar novamente',
          },
        ]
      : []),
    {
      action: 'export-json',
      label: 'Exportar JSON',
      description: 'Baixar o histórico estruturado',
      separatorBefore: activeConversationMenu.canManageAgent || activeConversationMenu.canInspect,
    },
    {
      action: 'export-md',
      label: 'Exportar markdown',
      description: 'Baixar uma cópia para leitura',
    },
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
      minWidth={260}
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
  generating,
}: {
  conversation: ConversationListItemResponse;
  activeId: string | null;
  activeConversationMenu?: ActiveConversationMenuOptions;
  onSelect: (id: string) => void;
  onConversationAction?: (conversationId: string, action: ConversationRowAction) => void;
  generating?: boolean;
}) {
  const [hovered, setHovered] = useState(false);
  const muted = isPlaceholderConversation(conversation);
  const isActive = conversation.id === activeId;
  const worktreeBranch = conversationWorktreeBranch(conversation);

  return (
    <li
      className="lk-conversation-row"
      data-selected={isActive}
      data-running={Boolean(generating)}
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
          {generating && (
            <span className="lk-sr-only" role="status">
              Execução em andamento
            </span>
          )}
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
  generatingConversationIds = new Set(),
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
  archived = false,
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
            <div
              style={{
                ...sectionHeaderStyle,
                paddingTop: sectionIndex > 0 ? 14 : 8,
              }}
            >
              {section.label}
            </div>
            <ul
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 2,
                margin: 0,
                padding: 0,
                listStyle: 'none',
              }}
            >
              {section.items.map((conversation) => (
                <ConversationRow
                  key={conversation.id}
                  conversation={conversation}
                  generating={generatingConversationIds.has(conversation.id)}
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
            {query
              ? 'Nenhuma conversa corresponde à busca.'
              : archived
                ? 'Nenhuma conversa arquivada. As conversas arquivadas aparecem aqui para consulta e recuperação.'
                : 'Nenhuma conversa ainda. Crie uma conversa com um agente para começar.'}
          </div>
        )}
      </div>

      <div style={footerStyle}>
        <div style={{ position: 'relative' }}>
          <Icon
            name="Search"
            size="sm"
            style={{
              position: 'absolute',
              left: 10,
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--lk-fg-3)',
            }}
          />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar por título ou destino"
            style={{
              ...sidebarControlStyle,
              paddingLeft: 32,
              width: '100%',
              boxSizing: 'border-box',
            }}
            aria-label="Buscar conversas por título ou agente"
          />
        </div>

        {onNewConversation && !archived && (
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
  const [worktreeMenuOpen, setWorktreeMenuOpen] = useState(false);
  const [worktreeMenuPosition, setWorktreeMenuPosition] = useState({
    left: 12,
    top: 12,
    width: 380,
  });
  const anchorRef = useRef<HTMLFieldSetElement | null>(null);
  const worktreeMenuRef = useRef<HTMLDivElement | null>(null);
  const canChooseWorkspace = Boolean(onWorktree && worktreeBasePicker);

  const worktreeTriggerRef = useRef<HTMLButtonElement | null>(null);
  const openNativeSelect = useRef<HTMLSelectElement | null>(null);
  const closeWorktreeMenu = () => {
    setWorktreeMenuOpen(false);
    requestAnimationFrame(() => worktreeTriggerRef.current?.focus());
  };

  useEffect(() => {
    if (!worktreeMenuOpen) {
      openNativeSelect.current = null;
      return;
    }
    const frame = requestAnimationFrame(() => worktreeMenuRef.current?.querySelector<HTMLElement>('input, select, button, [tabindex="0"]')?.focus());
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && !anchorRef.current?.contains(target) && !worktreeMenuRef.current?.contains(target)) setWorktreeMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [worktreeMenuOpen]);

  useLayoutEffect(() => {
    if (!worktreeMenuOpen) return;
    const positionMenu = () => {
      const anchor = anchorRef.current;
      const menu = worktreeMenuRef.current;
      if (!anchor || !menu) return;
      const anchorRect = anchor.getBoundingClientRect();
      const width = Math.min(380, window.innerWidth - 24);
      const height = Math.min(menu.offsetHeight, window.innerHeight - 24);
      const left = Math.min(Math.max(12, anchorRect.left), window.innerWidth - width - 12);
      const top = Math.min(Math.max(12, anchorRect.top - height - 6), window.innerHeight - height - 12);
      setWorktreeMenuPosition({ left, top, width });
    };
    positionMenu();
    window.addEventListener('resize', positionMenu);
    return () => window.removeEventListener('resize', positionMenu);
  }, [worktreeMenuOpen]);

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
      ref={anchorRef}
      aria-label="Criar nova conversa"
      style={{
        position: 'relative',
        minWidth: 0,
        margin: 0,
        padding: 0,
        border: 0,
      }}
      onBlurCapture={(event) => {
        const nextTarget = event.relatedTarget as Node | null;
        if (nextTarget && !event.currentTarget.contains(nextTarget) && !worktreeMenuRef.current?.contains(nextTarget)) setWorktreeMenuOpen(false);
      }}
    >
      <div style={{ display: 'grid', gap: 6 }}>
        <Button
          variant="primary"
          size="sm"
          leftIcon={<Icon name="Pencil" size="sm" />}
          onClick={() => {
            setWorktreeMenuOpen(false);
            onCurrent();
          }}
          aria-label="Nova conversa no workspace atual"
          title="Abrir um rascunho no workspace atual; nada é enviado ainda"
          style={{ width: '100%', justifyContent: 'center' }}
        >
          Nova conversa
        </Button>
        <span
          style={{
            fontSize: 10.5,
            color: 'var(--lk-fg-3)',
            textAlign: 'center',
          }}
        >
          No workspace atual
        </span>
        <Button
          ref={worktreeTriggerRef}
          size="sm"
          leftIcon={<Icon name="Git" size="sm" />}
          onClick={() => setWorktreeMenuOpen((open) => !open)}
          aria-label="Nova conversa em uma worktree"
          aria-haspopup="dialog"
          aria-expanded={worktreeMenuOpen}
          title="Escolher a base de uma worktree isolada antes de criar a conversa"
          style={{ width: '100%', justifyContent: 'center' }}
        >
          Em worktree…
        </Button>
      </div>
      {worktreeMenuOpen
        ? createPortal(
            <div
              ref={worktreeMenuRef}
              role="dialog"
              aria-label="Selecionar base da nova worktree"
              onPointerDownCapture={(event) => {
                if (event.target instanceof HTMLSelectElement) openNativeSelect.current = event.target;
              }}
              onChangeCapture={(event) => {
                if (event.target instanceof HTMLSelectElement) openNativeSelect.current = null;
              }}
              onKeyDownCapture={(event) => {
                if (!(event.target instanceof HTMLSelectElement)) return;
                if (event.key === ' ' || event.key === 'F4' || (event.altKey && event.key === 'ArrowDown')) openNativeSelect.current = event.target;
                else if (event.key === 'Enter') openNativeSelect.current = null;
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && !event.defaultPrevented) {
                  if (event.target === openNativeSelect.current) {
                    openNativeSelect.current = null;
                    event.stopPropagation();
                    return;
                  }
                  event.preventDefault();
                  event.stopPropagation();
                  closeWorktreeMenu();
                }
              }}
              style={{
                position: 'fixed',
                left: worktreeMenuPosition.left,
                top: worktreeMenuPosition.top,
                width: worktreeMenuPosition.width,
                maxHeight: 'calc(100vh - 24px)',
                overflowY: 'auto',
                boxSizing: 'border-box',
                zIndex: 'var(--lk-z-dropdown)',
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
                <span
                  style={{
                    color: 'var(--lk-fg-3)',
                    fontSize: 10.5,
                    lineHeight: 1.35,
                  }}
                >
                  Escolha a branch usada como base da worktree.
                </span>
              </div>
              {worktreeBasePicker}
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setWorktreeMenuOpen(false);
                  onWorktree?.();
                }}
                disabled={worktreeCreationDisabled}
                title={worktreeCreationDisabled ? worktreeCreationDisabledReason : undefined}
                aria-describedby={worktreeCreationDisabled && worktreeCreationDisabledReason ? 'lk-worktree-create-reason' : undefined}
                style={{ width: '100%', justifyContent: 'center' }}
              >
                Criar em worktree
              </Button>
              <Button size="sm" variant="ghost" onClick={closeWorktreeMenu}>
                Cancelar
              </Button>
              {worktreeCreationDisabled && worktreeCreationDisabledReason ? (
                <span
                  id="lk-worktree-create-reason"
                  role="alert"
                  style={{
                    color: 'var(--lk-err)',
                    fontSize: 10.5,
                    lineHeight: 1.35,
                  }}
                >
                  {worktreeCreationDisabledReason}
                </span>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </fieldset>
  );
}
