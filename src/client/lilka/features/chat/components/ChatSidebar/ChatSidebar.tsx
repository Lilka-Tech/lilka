import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConvItem } from '@/client/lilka/components/molecules/ConvItem';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Panel } from '@/client/lilka/components/ui/panel';
import { Skeleton } from '@/client/lilka/components/ui/skeleton';
import { Text } from '@/client/lilka/components/ui/text';
import { ActionMenu, type ActionMenuItem } from '@/client/lilka/features/chat/components/ActionMenu';
import type { ChatAction } from '@/client/lilka/features/chat/components/ChatActionsMenu';
import { isPlaceholderConversation } from '@/client/lilka/features/chat/conversationPresentation';
import { t, UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import { SIDEBAR_RAIL_MIN_WIDTH, useSidebarRail, WORK_SIDEBAR_MAX_WIDTH } from '@/client/lilka/layouts/WorkspaceSidebar/WorkspaceSidebar';
import type { ConversationListItemResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import styles from './ChatSidebar.module.css';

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

function ConversationListSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <Stack role="status" aria-busy="true" aria-label={uiText('ui.loading.efa64f')} gap={2}>
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} height={34} radius="var(--lk-r-md)" width={index % 3 === 0 ? '88%' : '100%'} />
      ))}
    </Stack>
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
      className={`lk-conversation-row ${styles.conversationRow}`}
      data-selected={isActive}
      data-running={Boolean(generating)}
      data-rail={rail ? 'true' : undefined}
      style={{ paddingLeft: renderThreadChildren && !rail ? 20 : undefined }}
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
      {header ? <div className={styles.header}>{header}</div> : null}
      <div className={`lk-chat-sidebar-list ${rail ? styles.railList : styles.list}`} aria-live="polite">
        {isLoadingInitial && !rail ? <ConversationListSkeleton /> : null}
        {!isLoadingInitial &&
          sections.map((section, sectionIndex) => (
            <section key={section.key} aria-label={section.label}>
              {!rail && (
                <div className={styles.sectionHeader} style={{ paddingTop: sectionIndex > 0 ? 14 : 8 }}>
                  {section.label}
                </div>
              )}
              <ul className={styles.sectionItems} style={{ gap: rail ? 4 : 2 }}>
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

      <div className={`lk-chat-sidebar-footer ${rail ? styles.railFooter : styles.footer}`} data-rail={rail ? 'true' : undefined}>
        {!rail && (
          <div className={styles.searchWrap}>
            <Icon
              name="Search"
              size="sm"
              className={styles.searchIcon}
            />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={uiText('work.searchThreads')}
              style={{ ...inputStyle, paddingLeft: 32, height: 34 }}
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
            className={styles.importButton}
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
      data-rail={rail ? 'true' : undefined}
      className={styles.newChatFieldset}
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
            <Panel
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
              as="div" radius={10} padding={12} className={styles.worktreeMenu} style={{
                left: worktreeMenuPosition.left,
                top: worktreeMenuPosition.top,
                width: worktreeMenuPosition.width,
              }}
            >
              <div className={styles.worktreeMenuHeader}>
                <Text as="strong" tone="default" className={styles.worktreeMenuTitle}>{t('chat.isolatedChatTitle')}</Text>
                <Text
                  as="span" tone="muted" leading={1.35} className={styles.worktreeMenuHint}
                >
                  {t('chat.worktreeBaseHelp')}
                </Text>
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
                className={styles.worktreeCreateButton}
              >
                {t('chat.createInWorktree')}
              </Button>
              <Button size="sm" variant="ghost" onClick={closeWorktreeMenu}>
                {t('common.cancel')}
              </Button>
              {worktreeCreationDisabled && worktreeCreationDisabledReason ? (
                <Text
                  id="lk-worktree-create-reason"
                  role="alert"
                  as="span" tone="err" leading={1.35} className={styles.worktreeMenuHint}
                >
                  {worktreeCreationDisabledReason}
                </Text>
              ) : null}
            </Panel>,
            document.body,
          )
        : null}
    </fieldset>
  );
}
