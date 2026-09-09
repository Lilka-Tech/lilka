import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import {
  type AppearanceBackgroundActivity,
  type AppearanceBackgroundDefinition,
  AppearanceBackgroundDefinitionSchema,
} from '@/server/shared/schemas/appearance-schemas';

export type ActiveAppearanceBackground = {
  id: string;
  name: string;
  definition: AppearanceBackgroundDefinition;
  isBuiltin: boolean;
};

const FALLBACK_DEFINITION: AppearanceBackgroundDefinition = {
  manifestVersion: '1.0',
  kind: 'none',
  renderer: 'css',
  effect: 'none',
  colors: ['var(--lk-accent)'],
  opacity: 0,
  scale: 24,
  intensity: 0,
  speed: 0,
  reactive: false,
};

type BackgroundContextValue = {
  background: ActiveAppearanceBackground;
  activity: AppearanceBackgroundActivity;
  setActiveConversation: (conversationId: string | null) => void;
  reportConversationActivity: (conversationId: string, activity: AppearanceBackgroundActivity) => void;
};

const BackgroundContext = createContext<BackgroundContextValue | null>(null);

export function normalizeActiveBackground(value: unknown): ActiveAppearanceBackground {
  if (!value || typeof value !== 'object') return { id: 'none', name: uiText('appearance.no.effect.4f5d26'), definition: FALLBACK_DEFINITION, isBuiltin: true };
  const item = value as Record<string, unknown>;
  const parsed = AppearanceBackgroundDefinitionSchema.safeParse(item.definition);
  if (!parsed.success) return { id: 'none', name: uiText('appearance.no.effect.4f5d26'), definition: FALLBACK_DEFINITION, isBuiltin: true };
  return {
    id: typeof item.id === 'string' ? item.id : 'none',
    name: typeof item.name === 'string' ? item.name : 'Background',
    definition: parsed.data,
    isBuiltin: item.isBuiltin === true,
  };
}

export function BackgroundProvider({ children }: { children: ReactNode }) {
  const query = trpc.appearanceBackgroundRouter.queryActiveAppearanceBackground.useQuery(undefined, { staleTime: 30_000, retry: 1 });
  const background = useMemo(() => normalizeActiveBackground(query.data), [query.data]);
  const [activity, setActivity] = useState<AppearanceBackgroundActivity>('idle');
  const activeConversationRef = useRef<string | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    idleTimerRef.current = null;
  }, []);

  const setActiveConversation = useCallback(
    (conversationId: string | null) => {
      activeConversationRef.current = conversationId;
      clearIdleTimer();
      setActivity('idle');
    },
    [clearIdleTimer],
  );

  const reportConversationActivity = useCallback(
    (conversationId: string, next: AppearanceBackgroundActivity) => {
      if (activeConversationRef.current !== conversationId) return;
      clearIdleTimer();
      setActivity(next);
      if (next === 'completed' || next === 'error' || next === 'cancelled' || next === 'tool-error' || next === 'compaction-error') {
        idleTimerRef.current = setTimeout(() => {
          if (activeConversationRef.current === conversationId) setActivity('idle');
        }, 900);
      }
    },
    [clearIdleTimer],
  );

  useEffect(() => clearIdleTimer, [clearIdleTimer]);

  const value = useMemo(
    () => ({ background, activity, setActiveConversation, reportConversationActivity }),
    [activity, background, reportConversationActivity, setActiveConversation],
  );
  return <BackgroundContext.Provider value={value}>{children}</BackgroundContext.Provider>;
}

export function useBackground() {
  const context = useContext(BackgroundContext);
  if (!context) throw new Error('useBackground must be used within BackgroundProvider');
  return context;
}
