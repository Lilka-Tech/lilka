import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { projectAgenciesPath, projectHarnessPath, readLastActiveProjectId } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { trpc } from '@/client/lilka/service';
import styles from './InboxPage.module.css';
import { notificationMeta, notificationMetadataChips, relativeTime } from './utils';

const PREF_TOGGLES = [
  { key: 'taskCompleted', label: 'Task concluída' },
  { key: 'taskFailed', label: 'Task falhou' },
  { key: 'triggerFailed', label: 'Trigger falhou' },
  { key: 'agentMessage', label: 'Mensagem do agente' },
  { key: 'improvementProposal', label: 'Proposta de melhoria' },
  { key: 'autoApplyImprovementProposals', label: 'Aplicar propostas automaticamente' },
  { key: 'agencyCompleted', label: 'Agência concluída' },
  { key: 'taskReportReady', label: 'Relatório de worktree pronto' },
] as const;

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

export function InboxPage() {
  const navigate = useNavigate();
  const { setMode } = useAppMode();
  const [showPrefs, setShowPrefs] = useState(false);
  const utils = trpc.useUtils();
  const { data, isLoading } = trpc.notificationRouter.queryNotifications.useQuery({ limit: 50 });
  const { data: prefs } = trpc.notificationRouter.getPreferences.useQuery();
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
      return;
    }

    if (notification.type === 'task_report_ready' || notification.type === 'agency_completed') {
      const agencyId = typeof notification.metadata?.agencyId === 'string' ? notification.metadata.agencyId : null;
      const taskId = typeof notification.metadata?.taskId === 'string' ? notification.metadata.taskId : null;
      if (agencyId) {
        navigateToAgencyTask(navigate, setMode, agencyId, taskId);
      }
      return;
    }

    if (notification.type === 'task_completed' || notification.type === 'task_failed') {
      const taskId = typeof notification.metadata?.taskId === 'string' ? notification.metadata.taskId : null;
      const agencyId = typeof notification.metadata?.agencyId === 'string' ? notification.metadata.agencyId : null;
      if (agencyId) {
        navigateToAgencyTask(navigate, setMode, agencyId, taskId);
      }
    }
  };

  return (
    <div className={styles.pageContainer}>
      <header className={styles.header}>
        <h1 className={styles.title}>Inbox</h1>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button variant="default" size="sm" onClick={() => setShowPrefs((value) => !value)}>
            <Icon name="Settings" size="sm" />
            Configurações
          </Button>
          <Button variant="default" size="sm" onClick={() => markAllAsRead.mutate()} disabled={markAllAsRead.isPending || unreadCount === 0}>
            Marcar tudo como lido
          </Button>
        </div>
      </header>

      {showPrefs && prefs && (
        <div style={{ padding: '0 24px' }}>
          <div
            style={{
              background: 'var(--lk-panel)',
              border: '1px solid var(--lk-border)',
              borderRadius: 8,
              padding: 16,
              marginBottom: 16,
            }}
          >
            {PREF_TOGGLES.map(({ key, label }, index) => (
              <div
                key={key}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '8px 0',
                  borderBottom: index < PREF_TOGGLES.length - 1 ? '1px solid var(--lk-border)' : 'none',
                }}
              >
                <span style={{ fontSize: 13, color: 'var(--lk-fg)' }}>{label}</span>
                <input type="checkbox" checked={prefs[key]} onChange={(event) => updatePreferences.mutate({ [key]: event.target.checked })} />
              </div>
            ))}
          </div>
        </div>
      )}

      {isLoading ? (
        <EmptyState icon="Bell" title="Carregando…" description="Buscando suas notificações." density="fill" />
      ) : notifications.length === 0 ? (
        <EmptyState
          icon="Bell"
          title="Nenhuma notificação"
          description="Você está em dia. Agentes, agências e triggers enviarão avisos importantes para cá."
          density="fill"
        />
      ) : (
        <div className={styles.listContainer}>
          {notifications.map((n) => {
            const meta = notificationMeta(n.type);
            const metadataChips = notificationMetadataChips(n.type, n.metadata);
            return (
              <button
                type="button"
                key={n.id}
                className={`${styles.notificationCard} ${n.read ? styles['card--read'] : styles['card--unread']}`}
                onClick={() => openNotification(n)}
              >
                {!n.read && <span className={styles.dot} />}
                <Icon name={meta.icon} size="sm" style={{ marginTop: 2, color: 'var(--lk-fg-3)', flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className={styles.typeLabel}>{meta.label}</div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)' }}>{n.title}</div>
                  {n.description && <div className={styles.descriptionText}>{n.description}</div>}
                  {metadataChips.length > 0 && (
                    <div className={styles.metadataRow}>
                      {metadataChips.map((chip) => (
                        <span key={`${n.id}-${chip.key}`} className={styles.metadataChip} title={`${chip.label}: ${chip.value}`}>
                          <span className={styles.metadataChipLabel}>{chip.label}</span>
                          <span className={styles.metadataChipValue}>{chip.value}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <span className={styles.metaInfo}>{relativeTime(n.createdAt)}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
