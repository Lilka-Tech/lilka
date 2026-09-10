import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Toggle } from '@/client/lilka/components/molecules/Toggle/Toggle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { projectAgenciesPath, projectHarnessPath, readLastActiveProjectId } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import styles from './InboxPage.module.css';
import { INBOX_NOTIFICATIONS_QUERY } from './inboxQuery';
import { notificationMeta, notificationMetadataChips, notificationMetadataLine, relativeTime } from './utils';

const PREF_TOGGLES = [
  { key: 'taskCompleted', label: uiText('inbox.task.completed.99cb53') },
  { key: 'taskFailed', label: uiText('components.task.failed.d1e46a') },
  { key: 'triggerFailed', label: uiText('components.trigger.failed.d8214a') },
  { key: 'agentMessage', label: uiText('inbox.agent.message.e5adc9') },
  { key: 'improvementProposal', label: uiText('components.improvement.proposal.27fd6a') },
  { key: 'agencyCompleted', label: uiText('inbox.agency.completed.1a7d81') },
] as const;

function NotificationListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className={styles.listContainer} aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className={styles.skeletonRow}>
          <div className={`${styles.skeletonBlock} ${styles.skeletonIcon}`} />
          <div className={styles.skeletonContent}>
            <div className={`${styles.skeletonBlock} ${styles.skeletonTitle}`} />
            <div className={`${styles.skeletonBlock} ${styles.skeletonLine}`} />
          </div>
          <div className={`${styles.skeletonBlock} ${styles.skeletonMeta}`} />
        </div>
      ))}
    </div>
  );
}

function navigateToAgencyTask(
  navigate: ReturnType<typeof useNavigate>,
  setMode: ReturnType<typeof useAppMode>['setMode'],
  agencyId: string,
  taskId?: string | null,
) {
  setMode('projects');
  const projectId = readLastActiveProjectId();
  if (projectId) {
    const base = projectAgenciesPath(projectId, agencyId);
    navigate(taskId ? `${base}&task=${encodeURIComponent(taskId)}` : base);
    return;
  }
  navigate('/projects');
}

export interface InboxPanelProps {
  layout?: 'page' | 'modal';
  onClose?: () => void;
  titleId?: string;
}

type DateGroupId = 'today' | 'lastWeek' | 'lastMonth' | 'older';

const DATE_GROUP_ORDER: { id: DateGroupId; label: string }[] = [
  { id: 'today', label: uiText('inbox.group.today') },
  { id: 'lastWeek', label: uiText('inbox.group.lastWeek') },
  { id: 'lastMonth', label: uiText('inbox.group.lastMonth') },
  { id: 'older', label: uiText('inbox.group.older') },
];

const DAY_MS = 86_400_000;

function dateGroupFor(createdAt: string): DateGroupId {
  const ageDays = (Date.now() - new Date(createdAt).getTime()) / DAY_MS;
  if (ageDays < 1) return 'today';
  if (ageDays < 7) return 'lastWeek';
  if (ageDays < 30) return 'lastMonth';
  return 'older';
}

export function InboxPanel({ layout = 'page', onClose, titleId }: InboxPanelProps) {
  const navigate = useNavigate();
  const { setMode } = useAppMode();
  const [showPrefs, setShowPrefs] = useState(false);
  const utils = trpc.useUtils();
  const { data, isLoading } = trpc.notificationRouter.queryNotifications.useQuery(INBOX_NOTIFICATIONS_QUERY);
  const { data: prefs, isLoading: prefsLoading } = trpc.notificationRouter.getPreferences.useQuery(undefined, { enabled: showPrefs });
  const updatePreferences = trpc.notificationRouter.updatePreferences.useMutation({
    onSuccess: () => utils.notificationRouter.getPreferences.invalidate(),
  });
  const markAsRead = trpc.notificationRouter.markAsRead.useMutation({
    onSuccess: () => {
      utils.notificationRouter.queryNotifications.invalidate();
      utils.notificationRouter.countUnread.invalidate();
    },
  });
  const markAllAsRead = trpc.notificationRouter.markAllAsRead.useMutation({
    onSuccess: () => {
      utils.notificationRouter.queryNotifications.invalidate();
      utils.notificationRouter.countUnread.invalidate();
    },
  });

  const notifications = data ?? [];
  const unreadCount = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);
  const isModal = layout === 'modal';

  const openNotification = (notification: (typeof notifications)[number]) => {
    if (!notification.read) markAsRead.mutate({ id: notification.id });

    if (notification.type === 'improvement_proposal') {
      const proposalId = typeof notification.metadata?.proposalId === 'string' ? notification.metadata.proposalId : null;
      setMode('projects');
      const projectId = readLastActiveProjectId();
      if (projectId) {
        navigate(projectHarnessPath(projectId, { section: 'harness-improvements', proposal: proposalId }));
      } else {
        navigate('/projects');
      }
      onClose?.();
      return;
    }

    if (notification.type === 'improvement_awaiting_approval') {
      const proposalId = typeof notification.metadata?.proposalId === 'string' ? notification.metadata.proposalId : null;
      const projectId = typeof notification.metadata?.projectId === 'string' ? notification.metadata.projectId : readLastActiveProjectId();
      setMode('projects');
      if (projectId) {
        navigate(projectHarnessPath(projectId, { section: 'harness-improvements', proposal: proposalId }));
      } else {
        navigate('/projects');
      }
      onClose?.();
      return;
    }

    if (notification.type === 'task_report_ready' || notification.type === 'agency_completed') {
      const agencyId = typeof notification.metadata?.agencyId === 'string' ? notification.metadata.agencyId : null;
      const taskId = typeof notification.metadata?.taskId === 'string' ? notification.metadata.taskId : null;
      if (agencyId) {
        navigateToAgencyTask(navigate, setMode, agencyId, taskId);
        onClose?.();
      }
      return;
    }

    if (notification.type === 'task_completed' || notification.type === 'task_failed') {
      const taskId = typeof notification.metadata?.taskId === 'string' ? notification.metadata.taskId : null;
      const agencyId = typeof notification.metadata?.agencyId === 'string' ? notification.metadata.agencyId : null;
      if (agencyId) {
        navigateToAgencyTask(navigate, setMode, agencyId, taskId);
        onClose?.();
      }
    }
  };

  return (
    <>
      <header className={isModal ? styles.modalHeader : styles.header}>
        <div className={styles.headerMain}>
          <h1 id={titleId} className={styles.title}>
            {isModal ? uiText('inbox.notifications.e9c967') : 'Inbox'}
          </h1>
          {unreadCount > 0 ? (
            <span className={styles.unreadSummary}>
              {unreadCount} {uiText('inbox.unread.064644')}
            </span>
          ) : null}
        </div>
        <div className={styles.headerActions}>
          {isModal ? (
            <Button
              variant={showPrefs ? 'default' : 'ghost'}
              size="sm"
              iconOnly
              aria-label={uiText('inbox.notification.settings.d8b3a2')}
              title={uiText('inbox.settings.871f24')}
              aria-pressed={showPrefs}
              onClick={() => setShowPrefs((value) => !value)}
            >
              <Icon name="Settings" size="sm" />
            </Button>
          ) : null}
          {isModal && onClose ? (
            <Button variant="ghost" size="sm" iconOnly aria-label={uiText('inbox.close.notifications.c99068')} onClick={onClose}>
              <Icon name="X" size="sm" />
            </Button>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => markAllAsRead.mutate()} disabled={markAllAsRead.isPending || unreadCount === 0}>
              {uiText('components.mark.all.as.read.84ebe0')}
            </Button>
          )}
        </div>
      </header>

      {showPrefs ? (
        <div className={isModal ? styles.modalPrefsWrap : styles.pagePrefsWrap}>
          {prefsLoading || !prefs ? (
            <InlineStatus compact icon="Refresh">
              {uiText('inbox.loading.preferences.f50345')}
            </InlineStatus>
          ) : (
            <div className={styles.prefsCard}>
              <p className={styles.prefsHeading}>{uiText('components.alerts.14dce4')}</p>
              {PREF_TOGGLES.map(({ key, label }) => (
                <div key={key} className={styles.prefRow}>
                  <span className={styles.prefLabel}>{label}</span>
                  <Toggle
                    on={prefs[key]}
                    disabled={updatePreferences.isPending}
                    ariaLabel={label}
                    onChange={(checked) => updatePreferences.mutate({ [key]: checked })}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}

      <div className={isModal ? styles.modalBody : styles.pageBody}>
        {isLoading && notifications.length === 0 ? (
          <NotificationListSkeleton rows={isModal ? 4 : 6} />
        ) : notifications.length === 0 ? (
          <EmptyState
            icon="Bell"
            title={uiText('inbox.no.notifications.18a928')}
            description={uiText('inbox.agents.agencies.and.triggers.will.send.important.updates.here.8b633d')}
            density={isModal ? 'panel' : 'fill'}
          />
        ) : (
          (() => {
            const renderCard = (n: (typeof notifications)[number]) => {
              const meta = notificationMeta(n.type);
              const metadataLine = notificationMetadataLine(notificationMetadataChips(n.type, n.metadata));
              return (
                <button
                  type="button"
                  key={n.id}
                  className={`${styles.notificationCard} ${n.read ? styles['card--read'] : styles['card--unread']}`}
                  onClick={() => openNotification(n)}
                >
                  <span className={styles.iconWrap} aria-hidden="true">
                    <Icon name={meta.icon} size="sm" style={{ width: 13, height: 13 }} />
                  </span>
                  <div className={styles.cardContent}>
                    <div className={styles.cardTitle}>{n.title}</div>
                    {n.description ? <div className={styles.descriptionText}>{n.description}</div> : null}
                    {metadataLine ? <div className={styles.metaLine}>{metadataLine}</div> : null}
                  </div>
                  <span className={styles.metaInfo}>{relativeTime(n.createdAt)}</span>
                </button>
              );
            };

            if (isModal) {
              return <div className={styles.listContainer}>{notifications.map(renderCard)}</div>;
            }

            const grouped = new Map<DateGroupId, typeof notifications>();
            for (const n of notifications) {
              const group = dateGroupFor(n.createdAt);
              const bucket = grouped.get(group);
              if (bucket) bucket.push(n);
              else grouped.set(group, [n]);
            }

            return (
              <div className={styles.listContainer}>
                {DATE_GROUP_ORDER.filter((group) => grouped.has(group.id)).map((group) => (
                  <div key={group.id}>
                    <div className={styles.groupHeading}>{group.label}</div>
                    <div className={styles.groupItems}>{(grouped.get(group.id) ?? []).map(renderCard)}</div>
                  </div>
                ))}
              </div>
            );
          })()
        )}
      </div>

      {isModal && unreadCount > 0 ? (
        <footer className={styles.modalFooter}>
          <button type="button" className={styles.markAllButton} disabled={markAllAsRead.isPending} onClick={() => markAllAsRead.mutate()}>
            {uiText('components.mark.all.as.read.5dacc5')}
          </button>
        </footer>
      ) : null}
    </>
  );
}
