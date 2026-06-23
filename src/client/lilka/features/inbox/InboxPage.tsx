import { type CSSProperties, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { trpc } from '@/client/lilka/service';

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

function relativeTime(date: string): string {
  const diff = Date.now() - new Date(date).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'agora';
  if (mins < 60) return `${mins}min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

const panelStyle: CSSProperties = { background: 'var(--lk-panel)', border: '1px solid var(--lk-border)', borderRadius: 8, padding: 16, marginBottom: 16 };
const toggleRowStyle: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: '8px 0',
  borderBottom: '1px solid var(--lk-border)',
};

const PREF_TOGGLES = [
  { key: 'taskCompleted', label: 'Task concluída' },
  { key: 'taskFailed', label: 'Task falhou' },
  { key: 'boardTaskAwaiting', label: 'Tarefa aguardando validação' },
  { key: 'improvementProposal', label: 'Proposta de melhoria' },
  { key: 'triggerFailed', label: 'Trigger falhou' },
] as const;

export function InboxPage() {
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

  return (
    <div style={pageStyle}>
      <header style={headerStyle}>
        <h1 style={titleStyle}>Inbox</h1>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button variant="default" size="sm" onClick={() => setShowPrefs((v) => !v)}>
            <Icon name="Settings" size="sm" />
            Configurações
          </Button>
          <Button variant="default" size="sm" onClick={() => markAllAsRead.mutate()} disabled={markAllAsRead.isPending}>
            Marcar tudo como lido
          </Button>
        </div>
      </header>
      {showPrefs && prefs && (
        <div style={{ padding: '0 24px' }}>
          <div style={panelStyle}>
            {PREF_TOGGLES.map(({ key, label }, i) => (
              <div key={key} style={i < PREF_TOGGLES.length - 1 ? toggleRowStyle : { ...toggleRowStyle, borderBottom: 'none' }}>
                <span style={{ fontSize: 13, color: 'var(--lk-fg)' }}>{label}</span>
                <input type="checkbox" checked={prefs[key]} onChange={(e) => updatePreferences.mutate({ [key]: e.target.checked })} />
              </div>
            ))}
          </div>
        </div>
      )}
      {!isLoading && notifications.length === 0 ? (
        <EmptyState icon="Chat" title="Nenhuma notificação" description="Você está em dia! Novas notificações aparecerão aqui." density="fill" />
      ) : (
        <div style={listStyle}>
          {notifications.map((n) => (
            <div
              key={n.id}
              style={{ ...cardStyle, background: n.read ? 'transparent' : 'var(--lk-accent-soft)' }}
              onClick={() => !n.read && markAsRead.mutate({ id: n.id })}
              onKeyDown={(e) => e.key === 'Enter' && !n.read && markAsRead.mutate({ id: n.id })}
              role="button"
              tabIndex={0}
            >
              {!n.read && <span style={dotStyle} />}
              <Icon name="Chat" size="sm" style={{ marginTop: 2, color: 'var(--lk-fg-3)', flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)' }}>{n.title}</div>
                {n.description && <div style={descStyle}>{n.description}</div>}
              </div>
              <span style={metaStyle}>{relativeTime(n.createdAt)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
