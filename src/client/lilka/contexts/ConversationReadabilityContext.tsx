import { createContext, type CSSProperties, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';

export type ConversationReadability = {
  fontSize: 13.5 | 16 | 18;
  density: 'comfortable' | 'compact';
  motion: 'system' | 'reduce' | 'full' | 'off';
};
export const DEFAULT_CONVERSATION_READABILITY: ConversationReadability = { fontSize: 13.5, density: 'comfortable', motion: 'system' };
export function normalizeConversationReadability(value: unknown): ConversationReadability {
  const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  return {
    fontSize: record.fontSize === 16 || record.fontSize === 18 ? record.fontSize : 13.5,
    density: record.density === 'compact' ? 'compact' : 'comfortable',
    motion: record.motion === 'reduce' || record.motion === 'full' || record.motion === 'off' ? record.motion : 'system',
  };
}
type ReadabilityContext = { preference: ConversationReadability; apply: (preference: ConversationReadability) => void };
const Context = createContext<ReadabilityContext>({ preference: DEFAULT_CONVERSATION_READABILITY, apply: () => {} });
const key = (principal: string) => `lilka:conversation-readability:${encodeURIComponent(principal)}`;
function read(principal: string) {
  try {
    return normalizeConversationReadability(JSON.parse(localStorage.getItem(key(principal)) ?? '{}'));
  } catch {
    return DEFAULT_CONVERSATION_READABILITY;
  }
}

/** Personal display settings only; never persisted to a project, theme or agent. */
export function ConversationReadabilityProvider({ principal, children }: { principal: string; children: ReactNode }) {
  const [stored, setStored] = useState(() => ({ principal, preference: read(principal) }));
  const preference = useMemo(() => (stored.principal === principal ? stored.preference : read(principal)), [stored, principal]);
  useEffect(() => {
    setStored((current) => (current.principal === principal ? current : { principal, preference: read(principal) }));
  }, [principal]);
  const apply = (value: ConversationReadability) => {
    const next = normalizeConversationReadability(value);
    try {
      localStorage.setItem(key(principal), JSON.stringify(next));
    } catch {
      /* Keep the choice usable in memory. */
    }
    setStored({ principal, preference: next });
  };
  return <Context.Provider value={{ preference, apply }}>{children}</Context.Provider>;
}

/** A draft preview cannot mutate the active account's settings. */
export function ConversationReadabilityPreview({ preference, children }: { preference: ConversationReadability; children: ReactNode }) {
  return <Context.Provider value={{ preference, apply: () => {} }}>{children}</Context.Provider>;
}
export const useConversationReadability = () => useContext(Context);
export function conversationReadabilityStyle(preference: ConversationReadability): CSSProperties {
  return {
    '--lk-chat-font-size': `${preference.fontSize}px`,
    '--lk-chat-font-scale': preference.fontSize / 13.5,
    '--lk-chat-message-gap': preference.density === 'compact' ? '14px' : '22px',
    '--lk-chat-activity-gap': preference.density === 'compact' ? '4px' : '8px',
    '--lk-chat-message-padding': preference.density === 'compact' ? '8px 10px' : '11px 12px',
    '--lk-chat-user-padding': preference.density === 'compact' ? '8px 10px' : '10px 14px',
  } as CSSProperties;
}
export function useReducedDecorativeMotion() {
  const { preference } = useConversationReadability();
  const [systemReduced, setSystemReduced] = useState(
    () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true,
  );
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!media) return;
    const update = () => setSystemReduced(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return preference.motion === 'reduce' || preference.motion === 'off' || (preference.motion === 'system' && systemReduced);
}
