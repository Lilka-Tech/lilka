import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Skeleton } from '@/client/lilka/components/ui/skeleton';
import { useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { t as uiText } from '@/client/lilka/i18n';
import { OPEN_NOTIFICATIONS_POPOVER_EVENT } from '@/client/lilka/lib/events';
import { projectHarnessPath, readLastActiveProjectId, writeLastActiveProjectId } from '@/client/lilka/lib/projectWorkspaceStorage';
import { trpc } from '@/client/lilka/service';
import { INBOX_NOTIFICATIONS_QUERY } from './inboxQuery';
import styles from './NotificationsTitlebarPopover.module.css';
import { resolveAgencyNotificationDestination, resolveConversationNotificationDestination } from './notificationDestination';
import { useProjectActivity } from './useProjectActivity';
import { notificationMeta, notificationMetadataChips, notificationMetadataLine, relativeTime } from './utils';

type NotificationFilter = 'all' | 'unread';

type NotificationPrefKey =
  | 'conversationReply'
  | 'needsAttention'
  | 'agentMessage'
  | 'taskCompleted'
  | 'taskFailed'
  | 'agencyCompleted'
  | 'agencyFailed'
  | 'triggerFailed'
  | 'evalProposal';

interface NotificationPrefGroup {
  readonly id: string;
  readonly label: string;
  readonly items: readonly { readonly key: NotificationPrefKey; readonly label: string }[];
}

const POPOVER_WIDTH = 368;

function buildNotificationPrefGroups(): readonly NotificationPrefGroup[] {
  return [
    {
      id: 'conversations',
      label: uiText('settings.notifications.group.conversations'),
      items: [
        { key: 'conversationReply', label: uiText('notifications.type.conversationReply') },
        { key: 'needsAttention', label: uiText('notifications.type.needsAttention') },
        { key: 'agentMessage', label: uiText('settings.agent.message.ec5e4e') },
      ],
    },
    {
      id: 'executions',
      label: uiText('settings.notifications.group.executions'),
      items: [
        { key: 'taskCompleted', label: uiText('inbox.task.completed.99cb53') },
        { key: 'taskFailed', label: uiText('settings.task.failure.30f09d') },
        { key: 'agencyCompleted', label: uiText('inbox.agency.completed.1a7d81') },
        { key: 'agencyFailed', label: uiText('notifications.type.agencyFailed') },
      ],
    },
    {
      id: 'system',
      label: uiText('settings.notifications.group.system'),
      items: [
        { key: 'triggerFailed', label: uiText('settings.trigger.failure.75975f') },
        { key: 'evalProposal', label: uiText('evals.notification.proposal') },
      ],
    },
  ];
}

function readString(metadata: Record<string, unknown> | null | undefined, key: string): string | null {
  const value = metadata?.[key];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function PopoverSkeleton() {
  return (
    <div className={styles.list} aria-hidden="true">
      {['row-1', 'row-2', 'row-3'].map((rowKey) => (
        <div key={rowKey} className={styles.skeletonRow}>
          <Skeleton width={24} height={24} radius="6px" />
          <div className={styles.skeletonCol}>
            <Skeleton width="74%" height={11} />
            <Skeleton width="52%" height={10} />
          </div>
          <Skeleton width={22} height={10} />
        </div>
      ))}
    </div>
  );
}

function PopoverNotificationPreferences() {
  const utils = trpc.useUtils();
  const prefsQuery = trpc.notificationRouter.getPreferences.useQuery();
  const updatePrefs = trpc.notificationRouter.updatePreferences.useMutation({
    onSuccess: () => void utils.notificationRouter.getPreferences.invalidate(),
  });
  const groups = useMemo(() => buildNotificationPrefGroups(), []);

  if (!prefsQuery.data) {
    return (
      <div className={styles.prefsWrap}>
        <InlineStatus compact>
          {prefsQuery.isError ? uiText('console.failed.to.load.preferences.28b52e') : uiText('console.loading.preferences.1c0f4e')}
        </InlineStatus>
      </div>
    );
  }

  const prefs = prefsQuery.data;

  return (
    <div className={styles.prefsWrap} data-testid="notifications-preferences-panel">
      {groups.map((group) => (
        <div key={group.id} className={styles.prefsGroup}>
          <div className={styles.prefsGroupTitle}>{group.label}</div>
          <div className={styles.prefsList}>
            {group.items.map((item) => (
              <div key={item.key} className={styles.prefsRow}>
                <span className={styles.prefsLabel}>{item.label}</span>
                <Toggle
                  on={Boolean(prefs[item.key])}
                  disabled={updatePrefs.isPending}
                  ariaLabel={item.label}
                  onChange={(checked) => updatePrefs.mutate({ [item.key]: checked })}
                />
              </div>
            ))}
          </div>
        </div>
      ))}
      {updatePrefs.isError ? <InlineStatus tone="error">{updatePrefs.error.message}</InlineStatus> : null}
    </div>
  );
}

export function NotificationsTitlebarPopover() {
  const navigate = useNavigate();
  const { setMode } = useAppMode();
  const utils = trpc.useUtils();
  const panelId = useId();
  const titleId = useId();

  const [open, setOpen] = useState(false);
  const [showPreferences, setShowPreferences] = useState(false);
  const [filter, setFilter] = useState<NotificationFilter>('all');
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const { unreadTotal } = useProjectActivity(true);
  const notificationsQuery = trpc.notificationRouter.queryNotifications.useQuery(INBOX_NOTIFICATIONS_QUERY, {
    enabled: open && !showPreferences,
  });
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, {
    enabled: open && !showPreferences,
    staleTime: 30_000,
  });

  const invalidateNotifications = useCallback(() => {
    void utils.notificationRouter.queryNotifications.invalidate();
    void utils.notificationRouter.countUnread.invalidate();
    void utils.notificationRouter.queryProjectActivity.invalidate();
  }, [utils]);

  const markAsRead = trpc.notificationRouter.markAsRead.useMutation({
    onSuccess: invalidateNotifications,
  });
  const markConversationAsRead = trpc.notificationRouter.markConversationAsRead.useMutation({
    onSuccess: invalidateNotifications,
  });
  const markAllAsRead = trpc.notificationRouter.markAllAsRead.useMutation({
    onSuccess: invalidateNotifications,
  });

  const computePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = Math.min(POPOVER_WIDTH, window.innerWidth - 16);
    const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
    setPos({ top: rect.bottom + 6, left });
  }, []);

  const closePopover = useCallback(() => {
    setOpen(false);
    setShowPreferences(false);
  }, []);

  const openPopover = useCallback(() => {
    computePosition();
    setShowPreferences(false);
    setOpen(true);
  }, [computePosition]);

  const togglePopover = useCallback(() => {
    setOpen((prev) => {
      const next = !prev;
      if (next) computePosition();
      else setShowPreferences(false);
      return next;
    });
  }, [computePosition]);

  useEffect(() => {
    const handler = () => openPopover();
    window.addEventListener(OPEN_NOTIFICATIONS_POPOVER_EVENT, handler);
    return () => window.removeEventListener(OPEN_NOTIFICATIONS_POPOVER_EVENT, handler);
  }, [openPopover]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (wrapperRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      closePopover();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closePopover();
        triggerRef.current?.focus();
      }
    };
    const handleResize = () => computePosition();
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, [closePopover, computePosition, open]);

  const projectNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const project of projectsQuery.data ?? []) {
      if (project.name?.trim()) map.set(project.id, project.name.trim());
    }
    return map;
  }, [projectsQuery.data]);

  const notifications = notificationsQuery.data ?? [];
  const loadedUnreadCount = useMemo(() => notifications.filter((item) => !item.read).length, [notifications]);
  const effectiveUnreadCount = open && notificationsQuery.data ? loadedUnreadCount : unreadTotal;

  const visibleNotifications = useMemo(() => (filter === 'unread' ? notifications.filter((item) => !item.read) : notifications), [filter, notifications]);

  const handleOpenNotification = async (notification: (typeof notifications)[number]) => {
    const conversationId = readString(notification.metadata, 'conversationId');
    const projectId = readString(notification.metadata, 'projectId');

    if (!notification.read) {
      if (conversationId) {
        markConversationAsRead.mutate({ conversationId });
      } else {
        markAsRead.mutate({ id: notification.id });
      }
    }

    if (projectId) writeLastActiveProjectId(projectId);

    if (notification.type === 'conversation_reply' || notification.type === 'needs_attention' || (notification.type === 'agent_message' && conversationId)) {
      setMode('projects');
      navigate(resolveConversationNotificationDestination(notification.metadata));
      closePopover();
      return;
    }

    if (notification.type === 'eval_proposal' || notification.type === 'eval_awaiting_approval') {
      const proposalId = readString(notification.metadata, 'proposalId');
      const targetProjectId = projectId ?? readLastActiveProjectId();
      setMode('projects');
      navigate(targetProjectId ? projectHarnessPath(targetProjectId, { section: 'harness-evals', proposal: proposalId }) : '/projects');
      closePopover();
      return;
    }

    if (notification.type === 'eval_run_failed') {
      const targetProjectId = projectId ?? readLastActiveProjectId();
      setMode('projects');
      navigate(targetProjectId ? projectHarnessPath(targetProjectId, { section: 'harness-evals' }) : '/projects');
      closePopover();
      return;
    }

    if (notification.type === 'trigger_failed') {
      const triggerId = readString(notification.metadata, 'triggerId');
      const targetProjectId = projectId ?? readLastActiveProjectId();
      setMode('projects');
      navigate(targetProjectId ? projectHarnessPath(targetProjectId, { section: 'harness-triggers', trigger: triggerId }) : '/projects');
      closePopover();
      return;
    }

    if (['task_report_ready', 'agency_completed', 'agency_failed', 'task_completed', 'task_failed', 'human_gate_pending'].includes(notification.type)) {
      const destination = await resolveAgencyNotificationDestination(notification.metadata, {
        task: (id) => utils.taskRouter.queryTaskById.fetch({ id }),
        agency: async (id) => {
          const agency = await utils.lineRouter.queryLineById.fetch({ id });
          return { projectId: typeof agency.projectId === 'string' ? agency.projectId : null };
        },
        lastProject: readLastActiveProjectId,
      });
      setMode('projects');
      navigate(destination);
      closePopover();
      return;
    }

    if (projectId) {
      setMode('projects');
      navigate(`/projects/${projectId}/work`);
    }
    closePopover();
  };

  const triggerLabel = uiText('notifications.popover.trigger');
  const prefsToggleLabel = showPreferences ? uiText('notifications.popover.back') : uiText('notifications.popover.openSettings');

  return (
    <div ref={wrapperRef} className={styles.wrapper}>
      <Tooltip label={triggerLabel}>
        <button
          ref={triggerRef}
          type="button"
          className="lk-electron-titlebar__item"
          data-testid="titlebar-notifications-trigger"
          aria-label={triggerLabel}
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          onMouseDown={(event) => event.preventDefault()}
          onClick={togglePopover}
        >
          <Icon name="Bell" size="sm" className={styles.triggerIcon} />
          {effectiveUnreadCount > 0 ? (
            <span className={styles.unreadBadge} data-testid="titlebar-notifications-badge" aria-hidden="true">
              {effectiveUnreadCount > 9 ? '9+' : effectiveUnreadCount}
            </span>
          ) : null}
        </button>
      </Tooltip>

      {open && pos
        ? createPortal(
            <section
              ref={panelRef}
              id={panelId}
              aria-labelledby={titleId}
              data-testid="titlebar-notifications-popover"
              className={styles.popover}
              style={{ top: pos.top, left: pos.left }}
            >
              <header className={styles.header}>
                <h2 id={titleId} className={styles.headerTitle}>
                  {showPreferences ? uiText('notifications.popover.preferencesTitle') : triggerLabel}
                </h2>
                <div className={styles.headerActions}>
                  {!showPreferences ? (
                    <button
                      type="button"
                      className={styles.markAllBtn}
                      data-testid="notifications-mark-all-read"
                      disabled={markAllAsRead.isPending || effectiveUnreadCount === 0}
                      onClick={() => markAllAsRead.mutate()}
                    >
                      {uiText('components.mark.all.as.read.84ebe0')}
                    </button>
                  ) : null}
                  <Tooltip label={prefsToggleLabel}>
                    <button
                      type="button"
                      className={showPreferences ? `${styles.iconBtn} ${styles.iconBtnActive}` : styles.iconBtn}
                      data-testid="notifications-open-settings"
                      aria-label={prefsToggleLabel}
                      aria-pressed={showPreferences}
                      onClick={() => setShowPreferences((prev) => !prev)}
                    >
                      <Icon name={showPreferences ? 'ChevL' : 'Settings'} size="sm" style={{ width: 13, height: 13 }} />
                    </button>
                  </Tooltip>
                </div>
              </header>

              {showPreferences ? (
                <div className={styles.body}>
                  <PopoverNotificationPreferences />
                </div>
              ) : (
                <>
                  <div className={styles.filtersBar}>
                    <button
                      type="button"
                      className={filter === 'all' ? `${styles.filterBtn} ${styles.filterBtnActive}` : styles.filterBtn}
                      aria-pressed={filter === 'all'}
                      data-testid="notifications-filter-all"
                      onClick={() => setFilter('all')}
                    >
                      <span>{uiText('notifications.popover.filter.all')}</span>
                    </button>
                    <button
                      type="button"
                      className={filter === 'unread' ? `${styles.filterBtn} ${styles.filterBtnActive}` : styles.filterBtn}
                      aria-pressed={filter === 'unread'}
                      data-testid="notifications-filter-unread"
                      onClick={() => setFilter('unread')}
                    >
                      <span>{uiText('notifications.popover.filter.unread')}</span>
                      {effectiveUnreadCount > 0 ? <span className={styles.filterCount}>{effectiveUnreadCount}</span> : null}
                    </button>
                  </div>

                  <div className={styles.body}>
                    {notificationsQuery.isLoading && notifications.length === 0 ? (
                      <PopoverSkeleton />
                    ) : visibleNotifications.length === 0 ? (
                      <div className={styles.emptyState} data-testid="notifications-empty-state">
                        <Icon name="Bell" size="md" className={styles.emptyIcon} aria-hidden="true" />
                        <p className={styles.emptyTitle}>
                          {filter === 'unread' ? uiText('notifications.popover.empty.unread') : uiText('notifications.popover.empty.all')}
                        </p>
                        <p className={styles.emptyHint}>{uiText('notifications.popover.empty.hint')}</p>
                      </div>
                    ) : (
                      <div className={styles.list}>
                        {visibleNotifications.map((item) => {
                          const meta = notificationMeta(item.type);
                          const projectId = readString(item.metadata, 'projectId');
                          const projectLabel = readString(item.metadata, 'projectName') ?? (projectId ? (projectNameById.get(projectId) ?? null) : null);
                          const metadataLine = notificationMetadataLine(notificationMetadataChips(item.type, item.metadata));
                          const summary = item.description?.trim() || metadataLine;

                          return (
                            <button
                              key={item.id}
                              type="button"
                              data-testid={`notification-item-${item.id}`}
                              data-unread={item.read ? 'false' : 'true'}
                              className={item.read ? styles.item : `${styles.item} ${styles.itemUnread}`}
                              onClick={() => void handleOpenNotification(item)}
                            >
                              <span className={styles.itemIconWrap} aria-hidden="true">
                                <Icon name={meta.icon} size="sm" style={{ width: 13, height: 13 }} />
                              </span>
                              <div className={styles.itemBody}>
                                <div className={styles.itemTopRow}>
                                  {projectLabel ? <span className={styles.projectTag}>{projectLabel}</span> : null}
                                  <span className={styles.itemTitle}>{item.title}</span>
                                </div>
                                {summary ? <div className={styles.itemSummary}>{summary}</div> : null}
                              </div>
                              <span className={styles.itemMeta}>
                                <span className={styles.timeLabel}>{relativeTime(item.createdAt)}</span>
                                {!item.read ? <span className={styles.unreadDot} aria-hidden="true" /> : null}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              )}
            </section>,
            document.body,
          )
        : null}
    </div>
  );
}
