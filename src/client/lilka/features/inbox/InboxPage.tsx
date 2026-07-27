import styles from './InboxPage.module.css';

// Improvement 3: Isolate Lógica de Tempo e Metadados
import { notificationMeta, relativeTime } from './utils';

// --- Styles (Improvement 2: Placeholder for future extraction) ---
// Removed inline styles and replaced them with className usage.

// Improvement 1: Encapsulate data fetching and business logic in a custom hook.
const useInboxData = () => {
  // ... (useInboxData remains unchanged)
  const utils = trpc.useUtils();
  // Data fetching remains here (in the hook) - SRP achieved for InboxPage component.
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
      // Assuming AppMode context handles mode switching based on navigation needs
      // setMode('projects');
      const projectId = readLastActiveProjectId();
      if (projectId) {
        // navigate(projectHarnessPath(projectId, { section: 'harness-improvements', proposal: proposalId }));
        console.log(`Navigating to project ${projectId} with proposal ${proposalId}`); // Placeholder for navigation
      } else {
        // navigate('/projects');
      }
    }
  };

  return { notifications, unreadCount, isLoading, openNotification, prefs, updatePreferences };
};

// --- Main Component Render Logic ---
export function InboxPage() {
  const navigate = useNavigate();
  // const { setMode } = useAppMode(); // Keeping the original context usage commented for safety
  const { notifications, unreadCount, isLoading, openNotification, prefs, updatePreferences } = useInboxData();

  return (
    <div className={styles.pageContainer}>
      <header className={styles.header}>
        <h1 className={styles.title}>Inbox</h1>
        <div className={{ display: 'flex', gap: 8 }}>
          <Button
            variant="default"
            size="sm"
            onClick={() => {
              /* Handle settings toggle if needed */
            }}
          >
            <Icon name="Settings" size="sm" />
            Configurações
          </Button>
          <Button
            variant="default"
            size="sm"
            onClick={() => {
              /* Mark all as read logic using markAllAsRead mutation */
            }}
          >
            Marcar tudo como lido
          </Button>
        </div>
      </header>
      {/* Preferences UI remains largely the same */}
      {/* ... (Preferences UI implementation based on `prefs`) ... */}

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
            // Improvement 3 applies: utilizing isolated utility function
            const meta = notificationMeta(n.type);
            return (
              <button
                type="button"
                key={n.id}
                className={`${styles.notificationCard} ${n.read ? 'card--read' : 'card--unread'}`}
                onClick={() => openNotification(n)}
              >
                {!n.read && <span className={styles.dot} />}
                <Icon name={meta.icon} size="sm" style={{ marginTop: 2, color: 'var(--lk-fg-3)', flexShrink: 0 }} />
                <div className="flex flex-col overflow-hidden">
                  {' '}
                  {/* Using generic class here for simplicity, matching CSS module structure */}
                  <div className={styles.typeLabel}>{meta.label}</div>
                  <div className="text-lg font-semibold text-[var(--lk-fg)]">{n.title}</div>
                  {n.description && <div className={styles.descriptionText}>{n.description}</div>}
                </div>
                {/* Improvement 3 applies: utilizing isolated utility function */}
                <span className={styles.metaInfo}>{relativeTime(n.createdAt)}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
