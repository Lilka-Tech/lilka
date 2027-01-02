import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useChatShellState } from '@/client/lilka/features/chat/hooks/useChatShellState';
import { projectIdFromPath } from '@/client/lilka/lib/projectWorkspaceStorage';
import { trpc, trpcClient } from '@/client/lilka/service';

function resolveViewedConversationId(pathname: string, search: string, activeConversationId: string | null, isDraftOpen: boolean): string | null {
  const params = new URLSearchParams(search);
  const queryConversation = params.get('conversation')?.trim() || null;

  const projectId = projectIdFromPath(pathname);
  if (projectId) {
    const rest = pathname.slice(`/projects/${projectId}`.length);
    const onWorkSurface = rest === '' || rest === '/' || rest.startsWith('/work');
    if (!onWorkSurface) return null;
    if (params.get('view') === 'agencies') return null;
    if (queryConversation) return queryConversation;
    return isDraftOpen ? null : activeConversationId;
  }

  if (pathname === '/projects' && params.get('view') === 'home') {
    if (queryConversation) return queryConversation;
    return isDraftOpen ? null : activeConversationId;
  }

  return null;
}

/**
 * Syncs the user's currently viewed project/conversation and window focus state
 * with the backend notification service, and automatically clears unread alerts
 * for a conversation as soon as it is actively viewed.
 */
export function NotificationContextSync() {
  const location = useLocation();
  const utils = trpc.useUtils();
  const { activeConversationId, isDraftOpen } = useChatShellState();
  const [focused, setFocused] = useState(() => (typeof document === 'undefined' ? true : document.visibilityState !== 'hidden'));

  const projectId = useMemo(() => projectIdFromPath(location.pathname), [location.pathname]);
  const conversationId = useMemo(
    () => resolveViewedConversationId(location.pathname, location.search, activeConversationId, isDraftOpen),
    [activeConversationId, isDraftOpen, location.pathname, location.search],
  );

  useEffect(() => {
    const syncFocus = () => {
      const visible = document.visibilityState !== 'hidden';
      const hasFocus = typeof document.hasFocus === 'function' ? document.hasFocus() : true;
      setFocused(visible && hasFocus);
    };
    const handleBlur = () => setFocused(false);
    const handleFocus = () => setFocused(document.visibilityState !== 'hidden');

    syncFocus();
    document.addEventListener('visibilitychange', syncFocus);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('blur', handleBlur);
    return () => {
      document.removeEventListener('visibilitychange', syncFocus);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('blur', handleBlur);
    };
  }, []);

  const lastReportedRef = useRef<string>('');
  useEffect(() => {
    const key = `${projectId ?? ''}|${conversationId ?? ''}|${focused ? '1' : '0'}`;
    if (lastReportedRef.current === key) return;
    lastReportedRef.current = key;
    void trpcClient.notificationRouter.reportActiveContext.mutate({ projectId, conversationId, focused }).catch(() => undefined);
  }, [conversationId, focused, projectId]);

  const lastClearedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!focused || !conversationId) {
      lastClearedRef.current = null;
      return;
    }
    if (lastClearedRef.current === conversationId) return;
    lastClearedRef.current = conversationId;
    void trpcClient.notificationRouter.markConversationAsRead
      .mutate({ conversationId })
      .then(() => {
        void utils.notificationRouter.queryNotifications.invalidate();
        void utils.notificationRouter.countUnread.invalidate();
        void utils.notificationRouter.queryProjectActivity.invalidate();
      })
      .catch(() => undefined);
  }, [conversationId, focused, utils]);

  return null;
}
