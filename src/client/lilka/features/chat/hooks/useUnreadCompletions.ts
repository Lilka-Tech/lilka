import { useEffect, useRef, useState } from 'react';
import { trpcClient } from '@/client/lilka/service';

const storageKey = 'lilka:chat:unread-completions:v1';

/** Remember confirmed replies completed in the background until their chat is opened. */
export function useUnreadCompletions(running: ReadonlySet<string>, activeId: string | null, visible = true) {
  const [unread, setUnread] = useState<Set<string>>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
      return new Set(Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : []);
    } catch {
      return new Set();
    }
  });
  const previous = useRef(running);
  const current = useRef({ activeId, visible, running });
  current.current = { activeId, visible, running };

  useEffect(() => {
    const acknowledge = () => {
      if (!visible || !activeId || document.visibilityState === 'hidden') return;
      setUnread((value) => {
        if (!value.has(activeId)) return value;
        const next = new Set(value);
        next.delete(activeId);
        return next;
      });
    };
    acknowledge();
    document.addEventListener('visibilitychange', acknowledge);
    return () => document.removeEventListener('visibilitychange', acknowledge);
  }, [activeId, visible]);

  useEffect(() => {
    for (const id of previous.current) {
      if (running.has(id)) continue;
      void trpcClient.messageRouter.queryConversationMessagesPage
        .query({ conversationId: id, limit: 1 })
        .then((conversation) => {
          const latest = conversation.messages.at(-1);
          if (latest?.lifecycleStatus !== 'completed' || latest.role !== 'assistant') return;
          const state = current.current;
          if (state.running.has(id) || (state.visible && state.activeId === id && document.visibilityState !== 'hidden')) return;
          setUnread((value) => new Set([...value, id]));
        })
        .catch(() => {});
    }
    previous.current = running;
  }, [running]);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify([...unread]));
    } catch {
      /* Storage can be unavailable. */
    }
  }, [unread]);
  return unread;
}
