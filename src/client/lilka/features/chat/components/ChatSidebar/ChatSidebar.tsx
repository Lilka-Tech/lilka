import { type CSSProperties, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConvItem } from '@/client/lilka/components/molecules/ConvItem';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { ActionMenu, type ActionMenuItem } from '@/client/lilka/features/chat/components/ActionMenu';
import type { ChatAction } from '@/client/lilka/features/chat/components/ChatActionsMenu';
import { isPlaceholderConversation } from '@/client/lilka/features/chat/conversationPresentation';
import { t, UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import { SIDEBAR_RAIL_MIN_WIDTH, useSidebarRail, WORK_SIDEBAR_MAX_WIDTH } from '@/client/lilka/layouts/WorkspaceSidebar/WorkspaceSidebar';
import type { ConversationListItemResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';

export type ConversationRowAction = Extract<ChatAction, 'share' | 'rename' | 'delete' | 'manage-agent' | 'inspect' | 'export-json' | 'export-md'>;

export interface ActiveConversationMenuOptions {
  canManageAgent?: boolean;
  canInspect?: boolean;
}

export interface ChatSidebarProps {
  conversations: ConversationListItemResponse[];
  generatingConversationIds?: ReadonlySet<string>;
  unreadConversationIds?: ReadonlySet<string>;
  activeId: string | null;
  onSelect: (id: string) => void;
  onNewConversation?: () => void;
  onImportConversation?: () => void;
  onNewConversationInWorktree?: () => void;
  worktreeBasePicker?: ReactNode;
  worktreeCreationDisabled?: boolean;
  worktreeCreationDisabledReason?: string;
  onConversationAction?: (conversationId: string, action: ConversationRowAction) => void;
  activeConversationMenu?: ActiveConversationMenuOptions;
  targetIdentity: TargetIdentityMap;
  groupByAgent?: boolean;
  header?: ReactNode;
  renderThreadChildren?: (conversationId: string) => ReactNode;
  /** First fetch with no cached rows — show skeleton instead of an empty list or staggered pop-in. */
  isLoadingInitial?: boolean;
}

type TargetIdentityMap = Map<string, { name: string }>;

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
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};

const sidebarControlStyle: CSSProperties = {
  ...inputStyle,
  fontSize: 12,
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
  flexDirection: 'row',
  alignItems: 'center',
  gap: 8,
  background: 'var(--lk-bg-2)',
};

// Rail mode: the list becomes a centered stack of dots and the footer keeps only
// the round new-conversation button.
const railListStyle: CSSProperties = {
  padding: '8px 0 10px',
  overflowY: 'auto',
  overflowX: 'hidden',
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 4,
};

const railFooterStyle: CSSProperties = {
  flexShrink: 0,
  borderTop: '1px solid var(--lk-border)',
  padding: '10px 0',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 8,
  background: 'var(--lk-bg-2)',
};

const conversationSkeletonRowStyle: CSSProperties = {
  height: 34,
  borderRadius: 'var(--lk-r-md)',
  background: 'linear-gradient(90deg, var(--lk-bg-3) 0%, var(--lk-border) 50%, var(--lk-bg-3) 100%)',
  backgroundSize: '200% 100%',
  animation: 'lk-streaming-shimmer 1.2s ease-in-out infinite',
};

function ConversationListSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div role="status" aria-busy="true" aria-label={uiText('ui.loading.efa64f')} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} style={{ ...conversationSkeletonRowStyle, width: index % 3 === 0 ? '88%' : '100%' }} />
      ))}
    </div>
  );
}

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
      label: uiText('chat.no.messages.7ea994'),
      items: placeholders,
    });
  }
  return ordered;
}

function bucketConversationsByAgent(conversations: ConversationListItemResponse[], targetIdentity: TargetIdentityMap): ConversationSection[] {
  const sections = new Map<string, ConversationSection>();

  for (const conversation of conversations) {
    const targetKey = conversation.targetId ? `${conversation.kind}:${conversation.targetId}` : 'unassigned';
    const label = conversation.targetId ? getTargetLabel(conversation, targetIdentity) : uiText('chat.no.agent.8262a9');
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
  if (diffDays < 1) return { key: 'today', label: uiText('chat.today.ba0084') };
  if (diffDays < 2) return { key: 'yesterday', label: uiText('chat.yesterday.96dd86') };
  if (diffDays < 7) return { key: 'week', label: '7 dias anteriores' };
  if (diffDays < 30) return { key: 'month', label: '30 dias anteriores' };

  const month = date.toLocaleDateString(UI_LOCALE, {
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
    (conversation.kind === 'agency' ? uiText('components.agency.0a20ba') : uiText('components.agent.354b2d'))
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

export function rowActionItems(
  conversation: ConversationListItemResponse,
  activeConversationMenu?: ActiveConversationMenuOptions,
): ActionMenuItem<ConversationRowAction>[] {
  const lifecycleItems: ActionMenuItem<ConversationRowAction>[] = [
    { action: 'share', label: uiText('chat.share.conversation.ae8bd1') },
    { action: 'rename', label: uiText('chat.rename.conversation.4fd6e2') },
    {
      action: 'delete',
      label: uiText('chat.delete.conversation.594d4d'),
      danger: true,
      separatorBefore: true,
    },
  ];

  const activeItems: ActionMenuItem<ConversationRowAction>[] = [
    {
      action: 'manage-agent' as const,
      disabled: conversation.kind !== 'agent' || !conversation.targetId,
      label: uiText('chat.manage.agent.ee8005'),
      description: uiText('chat.edit.the.agent.in.the.project.f83519'),
    },
    {
      action: 'inspect' as const,
      disabled: !activeConversationMenu?.canInspect,
      label: uiText('components.view.activity.79b4df'),
      description: uiText('chat.inspect.this.conversation.without.running.it.again.94555a'),
    },
    {
      action: 'export-json',
      label: uiText('chat.export.json.0a6bd2'),
      description: uiText('chat.download.structured.history.131fe8'),
      separatorBefore: true,
    },
    {
      action: 'export-md',
      label: uiText('chat.export.markdown.1cb7fb'),
      description: uiText('chat.download.a.readable.copy.030bcc'),
    },
  ];

  return [...activeItems, ...lifecycleItems.map((item, index) => (index === 0 ? { ...item, separatorBefore: true } : item))];
}

function ConversationRowMenu({
  conversation,
  activeConversationMenu,
  onAction,
}: {
  conversation: ConversationListItemResponse;
  activeConversationMenu?: ActiveConversationMenuOptions;
  onAction: (action: ConversationRowAction) => void;
}) {
  return (
    <ActionMenu
      items={rowActionItems(conversation, activeConversationMenu)}
      minWidth={260}
      onAction={onAction}
      ariaLabel={uiText('chat.conversation.actions.18fbf9')}
      trigger={(open, toggle) => (
        <div className="lk-conversation-row__menu" data-open={open ? 'true' : undefined}>
          <button
            type="button"
            className="lk-conversation-row__more"
            aria-label={uiText('chat.more.conversation.actions.e6c1f4')}
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={(event) => {
              event.stopPropagation();
              toggle();
            }}
          >
            <Icon name="Dots" size="sm" />
          </button>
        </div>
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
  unread,
  rail = false,
  renderThreadChildren,
}: {
  conversation: ConversationListItemResponse;
  activeId: string | null;
  activeConversationMenu?: ActiveConversationMenuOptions;
  onSelect: (id: string) => void;
  onConversationAction?: (conversationId: string, action: ConversationRowAction) => void;
  generating?: boolean;
  unread?: boolean;
  rail?: boolean;
  renderThreadChildren?: (conversationId: string) => ReactNode;
}) {
  const muted = isPlaceholderConversation(conversation);
  const isActive = conversation.id === activeId;
  const worktreeBranch = conversationWorktreeBranch(conversation);

  return (
    <li
      className="lk-conversation-row"
      data-selected={isActive}
      data-running={Boolean(generating)}
      data-rail={rail ? 'true' : undefined}
      style={{ minWidth: 0, paddingLeft: renderThreadChildren && !rail ? 20 : undefined }}
    >
      <ConvItem
        id={conversation.id}
        title={conversation.title.trim() || uiText('chat.untitled.224273')}
        kind={conversation.kind}
        muted={muted}
        active={isActive}
        worktreeBranch={worktreeBranch}
        generating={generating}
        unread={unread}
        rail={rail}
        onClick={() => onSelect(conversation.id)}
      />
      {!rail ? renderThreadChildren?.(conversation.id) : null}
      {generating && (
        <span className="lk-sr-only" role="status">
          {uiText('chat.execution.in.progress.8b4289')}
        </span>
      )}
      {onConversationAction && !rail && (
        <div className="lk-conversation-row__menu-anchor">
          <ConversationRowMenu
            conversation={conversation}
            activeConversationMenu={activeConversationMenu}
            onAction={(action) => onConversationAction(conversation.id, action)}
          />
        </div>
      )}
    </li>
  );
}

export function ChatSidebar(props: ChatSidebarProps) {
  return (
    <WorkspaceSidebar
      title={uiText('work.threads')}
      ariaLabel={uiText('work.threads')}
      minWidth={SIDEBAR_RAIL_MIN_WIDTH}
      maxWidth={WORK_SIDEBAR_MAX_WIDTH}
      hideHeader
    >
      <ChatConversationList {...props} />
    </WorkspaceSidebar>
  );
}

/**
 * The shell-less body of the chat index: grouped conversation list, loading /
 * empty states, the search + new-conversation footer, and an optional header.
 *
 * Extracted from the `WorkspaceSidebar` casing so the same list can be rendered
 * either inside the left {@link ChatSidebar} (legacy laterality) or docked in
 * the right work side panel (inverted laterality). It intentionally does not
 * import or depend on `WorkspaceSidebar`; the `rail` behaviour degrades to the
 * expanded form via `useSidebarRail()`'s default `false` outside a sidebar.
 */
export function ChatConversationList({
  conversations,
  generatingConversationIds = new Set(),
  unreadConversationIds = new Set(),
  activeId,
  onSelect,
  onNewConversation,
  onImportConversation,
  onNewConversationInWorktree,
  worktreeBasePicker,
  worktreeCreationDisabled = false,
  worktreeCreationDisabledReason,
  onConversationAction,
  activeConversationMenu,
  targetIdentity,
  groupByAgent = false,
  header,
  renderThreadChildren,
  isLoadingInitial = false,
}: ChatSidebarProps) {
  const [query, setQuery] = useState('');
  const rail = useSidebarRail();

  const filtered = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return conversations.filter((conversation) => matchesConversationQuery(conversation, targetIdentity, normalizedQuery));
  }, [conversations, query, targetIdentity]);

  const sections = useMemo(
    () => (groupByAgent ? bucketConversationsByAgent(filtered, targetIdentity) : bucketConversations(filtered)),
    [filtered, groupByAgent, targetIdentity],
  );

  return (
    <>
      {header ? <div style={{ flexShrink: 0 }}>{header}</div> : null}
      <div className="lk-chat-sidebar-list" style={rail ? railListStyle : listStyle} aria-live="polite">
        {isLoadingInitial && !rail ? <ConversationListSkeleton /> : null}
        {!isLoadingInitial &&
          sections.map((section, sectionIndex) => (
            <section key={section.key} aria-label={section.label}>
              {!rail && (
                <div
                  style={{
                    ...sectionHeaderStyle,
                    paddingTop: sectionIndex > 0 ? 14 : 8,
                  }}
                >
                  {section.label}
                </div>
              )}
              <ul
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: rail ? 4 : 2,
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
                    unread={unreadConversationIds.has(conversation.id)}
                    activeId={activeId}
                    activeConversationMenu={activeConversationMenu}
                    onSelect={onSelect}
                    onConversationAction={onConversationAction}
                    rail={rail}
                    renderThreadChildren={renderThreadChildren}
                  />
                ))}
              </ul>
            </section>
          ))}
        {!isLoadingInitial && sections.length === 0 && !rail && (
          <EmptyState
            icon="Chat"
            density="inline"
            role="status"
            title={
              query ? uiText('chat.no.conversations.match.your.search.ca4fd5') : uiText('chat.no.conversations.yet.start.a.conversation.with.an.agent.3bb60d')
            }
          />
        )}
      </div>

      <div className="lk-chat-sidebar-footer" data-rail={rail ? 'true' : undefined} style={rail ? railFooterStyle : footerStyle}>
        {!rail && (
          <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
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
              placeholder={uiText('work.searchThreads')}
              style={{
                ...sidebarControlStyle,
                paddingLeft: 32,
                height: 34,
                paddingBlock: 0,
                width: '100%',
                boxSizing: 'border-box',
              }}
              aria-label={uiText('work.searchThreads')}
            />
          </div>
        )}

        {!rail && onImportConversation && (
          <Button
            type="button"
            variant="default"
            size="sm"
            iconOnly
            aria-label={uiText('chat.importMarkdown.button')}
            title={uiText('chat.importMarkdown.button')}
            onClick={onImportConversation}
            style={{ width: 34, height: 34, flexShrink: 0 }}
          >
            <Icon name="FolderImport" size="sm" aria-hidden="true" />
          </Button>
        )}

        {onNewConversation && (
          <NewConversationButton
            onCurrent={onNewConversation}
            onWorktree={onNewConversationInWorktree}
            worktreeBasePicker={worktreeBasePicker}
            worktreeCreationDisabled={worktreeCreationDisabled}
            worktreeCreationDisabledReason={worktreeCreationDisabledReason}
            rail={rail}
          />
        )}
      </div>
    </>
  );
}

export function NewConversationButton({
  onCurrent,
  onWorktree,
  worktreeBasePicker,
  worktreeCreationDisabled = false,
  worktreeCreationDisabledReason,
  rail = false,
}: {
  onCurrent: () => void;
  onWorktree?: () => void;
  worktreeBasePicker?: ReactNode;
  worktreeCreationDisabled?: boolean;
  worktreeCreationDisabledReason?: string;
  rail?: boolean;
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
  // In rail mode we only expose the single round "new conversation" button; the
  // worktree/git split control is hidden to keep the rail one-icon wide.
  const showWorktreeControl = canChooseWorkspace && !rail;
  const closeWorktreeMenu = useCallback(() => {
    setWorktreeMenuOpen(false);
    requestAnimationFrame(() => worktreeTriggerRef.current?.focus());
  }, []);

  useEffect(() => {
    if (!worktreeMenuOpen) {
      openNativeSelect.current = null;
      return;
    }
    const frame = requestAnimationFrame(() => worktreeMenuRef.current?.querySelector<HTMLElement>('input, select, button, [tabindex="0"]')?.focus());
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && !anchorRef.current?.contains(target) && !worktreeMenuRef.current?.contains(target)) closeWorktreeMenu();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeWorktreeMenu();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [worktreeMenuOpen, closeWorktreeMenu]);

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

  return (
    <fieldset
      ref={anchorRef}
      aria-label={t('work.newThread')}
      style={{
        position: 'relative',
        flexShrink: 0,
        minWidth: 0,
        margin: 0,
        padding: 0,
        border: 0,
        width: rail ? '100%' : undefined,
        display: rail ? 'flex' : undefined,
        justifyContent: rail ? 'center' : undefined,
      }}
      onBlurCapture={(event) => {
        const nextTarget = event.relatedTarget as Node | null;
        if (nextTarget && !event.currentTarget.contains(nextTarget) && !worktreeMenuRef.current?.contains(nextTarget)) setWorktreeMenuOpen(false);
      }}
    >
      <div className="lk-new-chat-control" data-picker-open={worktreeMenuOpen} data-rail={rail ? 'true' : undefined}>
        {showWorktreeControl && (
          <div className="lk-new-chat-control__worktree">
            <button
              ref={worktreeTriggerRef}
              type="button"
              className="lk-new-chat-control__button"
              aria-label={t('chat.newChatWorktree')}
              title={t('chat.newChatWorktree')}
              aria-haspopup="dialog"
              aria-expanded={worktreeMenuOpen}
              onClick={() => setWorktreeMenuOpen((open) => !open)}
            >
              <Icon name="Git" size="sm" aria-hidden />
            </button>
          </div>
        )}
        <button
          type="button"
          className="lk-new-chat-control__button lk-new-chat-control__current"
          aria-label={t('work.newThread')}
          title={t('work.newThread')}
          onClick={() => {
            setWorktreeMenuOpen(false);
            onCurrent();
          }}
        >
          <Icon name="Pencil" size="sm" aria-hidden />
        </button>
      </div>
      {worktreeMenuOpen
        ? createPortal(
            <div
              ref={worktreeMenuRef}
              role="dialog"
              aria-label={t('chat.worktreeBaseTitle')}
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
                <strong style={{ color: 'var(--lk-fg)', fontSize: 12.5 }}>{t('chat.isolatedChatTitle')}</strong>
                <span
                  style={{
                    color: 'var(--lk-fg-3)',
                    fontSize: 10.5,
                    lineHeight: 1.35,
                  }}
                >
                  {t('chat.worktreeBaseHelp')}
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
                {t('chat.createInWorktree')}
              </Button>
              <Button size="sm" variant="ghost" onClick={closeWorktreeMenu}>
                {t('common.cancel')}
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
