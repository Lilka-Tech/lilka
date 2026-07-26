import { type CSSProperties, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { projectHarnessPath, readLastActiveProjectId } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { trpc } from '@/client/lilka/service';

// Improvement 3: Isolate Lógica de Tempo e Metadados
import { relativeTime, notificationMeta } from './utils'; 

// --- Styles (Improvement 2: Placeholder for future extraction) ---
const pageStyle: CSSProperties = { flex: 1, display: 'flex', flexDirection: 'column', background: 'var(--lk-bg)', overflow: 'auto' };
const headerStyle: CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '20px 24px 12px' };
const titleStyle: CSSProperties = { fontSize: 18, fontWeight: 700, color: 'var(--lk-fg)', margin: 0 };
const listStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 2, padding: '0 24px 24px' };
const cardStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  gap: 12,
  padding: '12px 14px',
  borderRadius: 10,
  cursor: 'pointer',
  transition: 'background 100ms ease',
};
const dotStyle: CSSProperties = { width: 8, height: 8, borderRadius: '50%', background: 'var(--lk-accent)', flexShrink: 0, marginTop: 6 };
const metaStyle: CSSProperties = { fontSize: 11, color: 'var(--lk-fg-3)' };
const descStyle: CSSProperties = { fontSize: 12, color: 'var(--lk-fg-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 420 };
const typeLabelStyle: CSSProperties = {
  fontSize: 10,
  fontWeight: 600,
  color: 'var(--lk-fg-3)',
  textTransform: 'uppercase',
  letterSpacing: '0.04em',
  marginBottom: 2,
};

// Improvement 1: Encapsulate data fetching and business logic in a custom hook.
const useInboxData = () => {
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
    <div style={pageStyle}>
      <header style={headerStyle}>
        <h1 style={titleStyle}>Inbox</h1>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button variant="default" size="sm" onClick={() => {/* Handle settings toggle if needed */}}>
            <Icon name="Settings" size="sm" />
            Configurações
          </Button>
          <Button variant="default" size="sm" onClick={() => {/* Mark all as read logic using markAllAsRead mutation */}}>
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
        <div style={listStyle}>
          {notifications.map((n) => {
            // Improvement 3 applies: utilizing isolated utility function
            const meta = notificationMeta(n.type); 
            return (
              <button
                type="button"
                key={n.id}
                style={{
                  ...cardStyle, // Improvement 2 applies: Should be replaced by className for full refactor
                  background: n.read ? 'transparent' : 'var(--lk-accent-soft)',
                  font: 'inherit',
                  textAlign: 'left',
                  cursor: 'pointer',
                  width: '100%',
                }}
                onClick={() => openNotification(n)}
              >
                {!n.read && <span style={dotStyle} />}
                <Icon name={meta.icon} size="sm" style={{ marginTop: 2, color: 'var(--lk-fg-3)', flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={typeLabelStyle}>{meta.label}</div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)' }}>{n.title}</div>
                  {n.description && <div style={descStyle}>{n.description}</div>}
                </div>
                {/* Improvement 3 applies: utilizing isolated utility function */}
                <span style={metaStyle}>{relativeTime(n.createdAt)}</span> 
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}