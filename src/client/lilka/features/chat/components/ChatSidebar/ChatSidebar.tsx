import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConvItem } from '@/client/lilka/components/molecules/ConvItem';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Skeleton } from '@/client/lilka/components/ui/skeleton';
import { ActionMenu, type ActionMenuItem } from '@/client/lilka/features/chat/components/ActionMenu';
import type { ChatAction } from '@/client/lilka/features/chat/components/ChatActionsMenu';
import { isPlaceholderConversation } from '@/client/lilka/features/chat/conversationPresentation';
import { WorkSidePanelFooter } from '@/client/lilka/features/projects/views/WorkSidePanelFooter';
import { t, UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import { SIDEBAR_RAIL_MIN_WIDTH, useSidebarRail, WORK_SIDEBAR_MAX_WIDTH } from '@/client/lilka/layouts/WorkspaceSidebar/WorkspaceSidebar';
import type { ConversationListItemResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import styles from './ChatSidebar.module.css';

export const LOCAL_DRAFT_CONVERSATION_ID = '__local_draft__';

export type ConversationRowAction = Extract<
  ChatAction,
  'share' | 'rename' | 'settle' | 'unsettle' | 'copy-id' | 'delete' | 'manage-agent' | 'inspect' | 'export-json' | 'export-md'
>;

export interface ActiveConversationMenuOptions {
  canManageAgent?: boolean;
  canInspect?: boolean;
  canSettle?: boolean;
}

export interface ChatSidebarProps {
  conversations: ConversationListItemResponse[];
  generatingConversationIds?: ReadonlySet<string>;
  unreadConversationIds?: ReadonlySet<string>;
  activeId: string | null;
  onSelect: (id: string) => void;
  onNewConversation?: () => void;
  onImportConversation?: () => void;
  onConversationAction?: (conversationId: string, action: ConversationRowAction) => void;
  activeConversationMenu?: ActiveConversationMenuOptions;
  targetIdentity: TargetIdentityMap;
  groupByAgent?: boolean;
  header?: ReactNode;
  renderThreadChildren?: (conversationId: string) => ReactNode;
  onOpenRelatedTask?: (conversation: ConversationListItemResponse) => void;
  onOpenRelatedDiff?: (conversation: ConversationListItemResponse) => void;
  /** First fetch with no cached rows — show skeleton instead of an empty list or staggered pop-in. */
  isLoadingInitial?: boolean;
  /** Hide the empty-conversations placeholder when there is no active search query (used on Home). */
  hideEmptyState?: boolean;
  /** Enables marking/unmarking conversations as settled and hides settled rows behind a discreet toggle. */
  settleEnabled?: boolean;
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
    if (conversation.id !== LOCAL_DRAFT_CONVERSATION_ID && isPlaceholderConversation(conversation)) {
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
  if (conversation.id === LOCAL_DRAFT_CONVERSATION_ID) {
    return [
      {
        action: 'delete',
        label: uiText('chat.delete.conversation.594d4d'),
        danger: true,
      },
    ];
  }
  const lifecycleItems: ActionMenuItem<ConversationRowAction>[] = [
    { action: 'copy-id', label: uiText('chat.copyId') },
    { action: 'share', label: uiText('chat.share.conversation.ae8bd1') },
    { action: 'rename', label: uiText('chat.rename.conversation.4fd6e2') },
    ...(activeConversationMenu?.canSettle
      ? [
          conversation.settled
            ? {
                action: 'unsettle' as const,
                label: uiText('chat.unsettle.action'),
                description: uiText('chat.unsettle.description'),
              }
            : {
                action: 'settle' as const,
                label: uiText('chat.settle.action'),
                description: uiText('chat.settle.description'),
              },
        ]
      : []),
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
  externalOpen,
  externalAnchorPoint,
  onOpenChange,
}: {
  conversation: ConversationListItemResponse;
  activeConversationMenu?: ActiveConversationMenuOptions;
  onAction: (action: ConversationRowAction) => void;
  externalOpen?: boolean;
  externalAnchorPoint?: { x: number; y: number } | null;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <ActionMenu
      items={rowActionItems(conversation, activeConversationMenu)}
      minWidth={260}
      onAction={onAction}
      externalOpen={externalOpen}
      externalAnchorPoint={externalAnchorPoint}
      onOpenChange={onOpenChange}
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
  settleEnabled = false,
  renderThreadChildren,
  onOpenRelatedTask,
  onOpenRelatedDiff,
}: {
  conversation: ConversationListItemResponse;
  activeId: string | null;
  activeConversationMenu?: ActiveConversationMenuOptions;
  onSelect: (id: string) => void;
  onConversationAction?: (conversationId: string, action: ConversationRowAction) => void;
  generating?: boolean;
  unread?: boolean;
  rail?: boolean;
  settleEnabled?: boolean;
  renderThreadChildren?: (conversationId: string) => ReactNode;
  onOpenRelatedTask?: (conversation: ConversationListItemResponse) => void;
  onOpenRelatedDiff?: (conversation: ConversationListItemResponse) => void;
}) {
  const isDraft = conversation.id === LOCAL_DRAFT_CONVERSATION_ID;
  const muted = !isDraft && isPlaceholderConversation(conversation);
  const isActive = conversation.id === activeId;
  const isSettled = !isDraft && Boolean(conversation.settled);
  const worktreeBranch = conversationWorktreeBranch(conversation);
  const hasLinkedTask = Boolean(!isDraft && conversation.linkedTaskId && conversation.targetId && onOpenRelatedTask);
  const hasRelatedDiff = Boolean(!isDraft && !hasLinkedTask && worktreeBranch && onOpenRelatedDiff);
  const canSettleRow = Boolean(settleEnabled && !isDraft && onConversationAction);
  const [menuOpen, setMenuOpen] = useState(false);
  const [contextMenuPoint, setContextMenuPoint] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const rowMenuOptions = useMemo(
    () => (settleEnabled ? { ...activeConversationMenu, canSettle: true } : activeConversationMenu),
    [activeConversationMenu, settleEnabled],
  );

  return (
    <li
      className={`lk-conversation-row ${styles.conversationRow}`}
      data-selected={isActive}
      data-draft={isDraft ? 'true' : undefined}
      data-settled={isSettled ? 'true' : undefined}
      data-running={Boolean(generating)}
      data-rail={rail ? 'true' : undefined}
      style={{ paddingLeft: renderThreadChildren && !rail ? 20 : undefined }}
      onContextMenu={(event) => {
        if (!onConversationAction || rail) return;
        event.preventDefault();
        setContextMenuPoint({ x: event.clientX, y: event.clientY });
        setMenuOpen(true);
      }}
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
      {!rail && !isDraft ? renderThreadChildren?.(conversation.id) : null}
      {generating && (
        <span className="lk-sr-only" role="status">
          {uiText('chat.execution.in.progress.8b4289')}
        </span>
      )}
      {(onConversationAction || hasLinkedTask || hasRelatedDiff) && !rail && (
        <div className="lk-conversation-row__menu-anchor" style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
          {hasLinkedTask ? (
            <div className="lk-conversation-row__menu">
              <button
                type="button"
                className={styles.rowQuickLink}
                aria-label={uiText('work.threads.openTask')}
                title={uiText('work.threads.openTask')}
                onClick={(event) => {
                  event.stopPropagation();
                  onOpenRelatedTask?.(conversation);
                }}
              >
                <Icon name="Agency" size="sm" />
              </button>
            </div>
          ) : hasRelatedDiff ? (
            <div className="lk-conversation-row__menu">
              <button
                type="button"
                className={styles.rowQuickLink}
                aria-label={uiText('work.threads.openDiff')}
                title={`${uiText('work.threads.openDiff')} (${worktreeBranch})`}
                onClick={(event) => {
                  event.stopPropagation();
                  onOpenRelatedDiff?.(conversation);
                }}
              >
                <Icon name="Git" size="sm" />
              </button>
            </div>
          ) : null}
          {canSettleRow ? (
            <div className="lk-conversation-row__menu">
              <button
                type="button"
                className={styles.rowQuickLink}
                aria-label={isSettled ? uiText('chat.unsettle.action') : uiText('chat.settle.action')}
                title={isSettled ? uiText('chat.unsettle.action') : uiText('chat.settle.action')}
                data-settle-action={isSettled ? 'unsettle' : 'settle'}
                onClick={(event) => {
                  event.stopPropagation();
                  onConversationAction?.(conversation.id, isSettled ? 'unsettle' : 'settle');
                }}
              >
                <Icon name={isSettled ? 'Refresh' : 'CircleCheck'} size="sm" />
              </button>
            </div>
          ) : null}
          {onConversationAction ? (
            <ConversationRowMenu
              conversation={conversation}
              activeConversationMenu={rowMenuOptions}
              externalOpen={menuOpen}
              externalAnchorPoint={contextMenuPoint}
              onOpenChange={(nextOpen) => {
                setMenuOpen(nextOpen);
                if (!nextOpen) setContextMenuPoint(null);
              }}
              onAction={(action) => onConversationAction(conversation.id, action)}
            />
          ) : null}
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
  onConversationAction,
  activeConversationMenu,
  targetIdentity,
  groupByAgent = false,
  header,
  renderThreadChildren,
  onOpenRelatedTask,
  onOpenRelatedDiff,
  isLoadingInitial = false,
  hideEmptyState = false,
  settleEnabled = false,
}: ChatSidebarProps) {
  const [query, setQuery] = useState('');
  const [showSettled, setShowSettled] = useState(false);
  const rail = useSidebarRail();

  const { activeConversations, settledConversations } = useMemo(() => {
    if (!settleEnabled) {
      return {
        activeConversations: conversations,
        settledConversations: [] as ConversationListItemResponse[],
      };
    }
    const active: ConversationListItemResponse[] = [];
    const settled: ConversationListItemResponse[] = [];
    for (const conversation of conversations) {
      if (conversation.id !== LOCAL_DRAFT_CONVERSATION_ID && conversation.settled) {
        settled.push(conversation);
      } else {
        active.push(conversation);
      }
    }
    return { activeConversations: active, settledConversations: settled };
  }, [conversations, settleEnabled]);

  const settledCount = settledConversations.length;
  useEffect(() => {
    if (settledCount === 0 && showSettled) setShowSettled(false);
  }, [settledCount, showSettled]);
  const viewingSettled = Boolean(settleEnabled && showSettled && settledCount > 0 && !rail);
  const visiblePool = viewingSettled ? settledConversations : activeConversations;

  const filtered = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return visiblePool.filter((conversation) => matchesConversationQuery(conversation, targetIdentity, normalizedQuery));
  }, [visiblePool, query, targetIdentity]);

  const sections = useMemo(
    () => (groupByAgent ? bucketConversationsByAgent(filtered, targetIdentity) : bucketConversations(filtered)),
    [filtered, groupByAgent, targetIdentity],
  );

  return (
    <>
      {header ? <div className={styles.header}>{header}</div> : null}
      {viewingSettled ? (
        <div className={styles.settledBanner} data-settled-banner="true">
          <span className={styles.settledBannerLabel}>
            <Icon name="CircleCheck" size="sm" aria-hidden="true" />
            <span>{uiText('chat.settle.header', { count: settledCount })}</span>
          </span>
          <button type="button" className={styles.settledBackButton} onClick={() => setShowSettled(false)}>
            {uiText('chat.settle.toggleHide')}
          </button>
        </div>
      ) : null}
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
                    settleEnabled={settleEnabled}
                    renderThreadChildren={renderThreadChildren}
                    onOpenRelatedTask={onOpenRelatedTask}
                    onOpenRelatedDiff={onOpenRelatedDiff}
                  />
                ))}
              </ul>
            </section>
          ))}
        {!isLoadingInitial && sections.length === 0 && !rail && !query && settleEnabled && settledCount > 0 && !viewingSettled && !hideEmptyState ? (
          <EmptyState
            icon="CircleCheck"
            density="inline"
            role="status"
            title={uiText('chat.settle.allSettled')}
            actions={[
              {
                label: uiText('chat.settle.toggleShow', {
                  count: settledCount,
                }),
                variant: 'secondary',
                onClick: () => setShowSettled(true),
              },
            ]}
          />
        ) : !isLoadingInitial && sections.length === 0 && !rail && (!hideEmptyState || Boolean(query)) ? (
          <EmptyState
            icon="Chat"
            density="inline"
            role="status"
            title={
              query ? uiText('chat.no.conversations.match.your.search.ca4fd5') : uiText('chat.no.conversations.yet.start.a.conversation.with.an.agent.3bb60d')
            }
          />
        ) : null}
      </div>

      {rail ? (
        <div className={`lk-chat-sidebar-footer ${styles.railFooter}`} data-rail="true">
          {onNewConversation && <NewConversationButton onCurrent={onNewConversation} rail />}
        </div>
      ) : (
        <WorkSidePanelFooter className="lk-chat-sidebar-footer">
          <div className={styles.searchWrap}>
            <Icon name="Search" size="sm" className={styles.searchIcon} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={uiText('work.searchThreads')}
              style={{
                ...inputStyle,
                paddingLeft: 28,
                height: 30,
                minHeight: 30,
                borderRadius: 6,
                fontSize: 12,
              }}
              aria-label={uiText('work.searchThreads')}
            />
          </div>

          {settleEnabled && settledCount > 0 ? (
            <button
              type="button"
              className={styles.settledToggle}
              data-settled-toggle="true"
              data-active={viewingSettled ? 'true' : undefined}
              aria-pressed={viewingSettled}
              aria-label={viewingSettled ? uiText('chat.settle.toggleHide') : uiText('chat.settle.toggleShow', { count: settledCount })}
              title={viewingSettled ? uiText('chat.settle.toggleHide') : uiText('chat.settle.toggleShow', { count: settledCount })}
              onClick={() => setShowSettled((current) => !current)}
            >
              <Icon name="CircleCheck" size="sm" aria-hidden="true" />
              <span className={styles.settledToggleCount}>{settledCount}</span>
            </button>
          ) : null}

          {onImportConversation && (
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

          {onNewConversation && <NewConversationButton onCurrent={onNewConversation} />}
        </WorkSidePanelFooter>
      )}
    </>
  );
}

export function NewConversationButton({ onCurrent, rail = false }: { onCurrent: () => void; rail?: boolean }) {
  return (
    <fieldset aria-label={t('work.newThread')} data-rail={rail ? 'true' : undefined} className={styles.newChatFieldset}>
      <div className="lk-new-chat-control" data-rail={rail ? 'true' : undefined}>
        <button
          type="button"
          className="lk-new-chat-control__button lk-new-chat-control__current"
          aria-label={t('work.newThread')}
          title={t('work.newThread')}
          onClick={onCurrent}
        >
          <Icon name="Pencil" size="sm" aria-hidden />
        </button>
      </div>
    </fieldset>
  );
}
