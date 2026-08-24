import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Toggle } from '@/client/lilka/components/molecules/Toggle/Toggle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { projectAgenciesPath, projectHarnessPath, readLastActiveProjectId } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { trpc } from '@/client/lilka/service';
import { INBOX_NOTIFICATIONS_QUERY } from './inboxQuery';
import styles from './InboxPage.module.css';
import { notificationMeta, notificationMetadataChips, notificationMetadataLine, relativeTime } from './utils';

const PREF_TOGGLES = [
  { key: 'taskCompleted', label: 'Task concluída' },
  { key: 'taskFailed', label: 'Task falhou' },
  { key: 'triggerFailed', label: 'Trigger falhou' },
  { key: 'agentMessage', label: 'Mensagem do agente' },
  { key: 'improvementProposal', label: 'Proposta de melhoria' },
  { key: 'agencyCompleted', label: 'Agência concluída' },
  { key: 'taskReportReady', label: 'Relatório de execução pronto' },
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
            {isModal ? 'Notificações' : 'Inbox'}
          </h1>
          {unreadCount > 0 ? <span className={styles.unreadSummary}>{unreadCount} não lidas</span> : null}
        </div>
        <div className={styles.headerActions}>
          <Button
            variant={showPrefs ? 'default' : 'ghost'}
            size="sm"
            iconOnly
            aria-label="Configurações de notificação"
            title="Configurações"
            aria-pressed={showPrefs}
            onClick={() => setShowPrefs((value) => !value)}
          >
            <Icon name="Settings" size="sm" />
          </Button>
          {isModal && onClose ? (
            <Button variant="ghost" size="sm" iconOnly aria-label="Fechar notificações" onClick={onClose}>
              <Icon name="X" size="sm" />
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => markAllAsRead.mutate()}
              disabled={markAllAsRead.isPending || unreadCount === 0}
            >
              Marcar tudo como lido
            </Button>
          )}
        </div>
      </header>

      {showPrefs ? (
        <div className={isModal ? styles.modalPrefsWrap : styles.pagePrefsWrap}>
          {prefsLoading || !prefs ? (
            <InlineStatus compact icon="Refresh">
              Carregando preferências...
            </InlineStatus>
          ) : (
            <div className={styles.prefsCard}>
              <p className={styles.prefsHeading}>Alertas</p>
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
            title="Nenhuma notificação"
            description="Agentes, agências e triggers enviarão avisos importantes para cá."
            density={isModal ? 'panel' : 'fill'}
          />
        ) : (
          <div className={styles.listContainer}>
            {notifications.map((n) => {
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
            })}
          </div>
        )}
      </div>

      {isModal && unreadCount > 0 ? (
        <footer className={styles.modalFooter}>
          <button
            type="button"
            className={styles.markAllButton}
            disabled={markAllAsRead.isPending}
            onClick={() => markAllAsRead.mutate()}
          >
            Marcar todas como lidas
          </button>
        </footer>
      ) : null}
    </>
  );
}
