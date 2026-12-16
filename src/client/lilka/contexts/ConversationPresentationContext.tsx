import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export type ActivityPresentationMode = 'summary' | 'detailed';
type Snapshot = { principal: string; mode: ActivityPresentationMode; showMetrics: boolean; expansions: Record<string, boolean> };
interface PresentationContext {
  showMetrics: boolean;
  setShowMetrics: (value: boolean) => void;
  mode: ActivityPresentationMode;
  setMode: (mode: ActivityPresentationMode) => void;
  expansions: Record<string, boolean>;
  setExpansions: (values: Record<string, boolean>) => void;
}
const Context = createContext<PresentationContext | null>(null);
const storageKey = (principal: string) => `lilka:conversation-presentation:${encodeURIComponent(principal)}`;
function read(principal: string): Snapshot {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey(principal)) ?? '{}');
    return {
      principal,
      mode: value.mode === 'detailed' ? 'detailed' : 'summary',
      // Inline chat generation metrics are hidden by default now that metrics live in Inspect.
      showMetrics: false,
      expansions: Object.fromEntries(Object.entries(value.expansions ?? {}).filter(([, open]) => typeof open === 'boolean')) as Record<string, boolean>,
    };
  } catch {
    return { principal, mode: 'summary', showMetrics: false, expansions: {} };
  }
}

/** Personal presentation only. Stores disclosure flags, never messages, prompts or project configuration. */
export function ConversationPresentationProvider({ principal, children }: { principal: string; children: ReactNode }) {
  const [stored, setStored] = useState(() => read(principal));
  // Never expose the previous account's choices while the account switch effect is pending.
  const snapshot = useMemo(() => (stored.principal === principal ? stored : read(principal)), [stored, principal]);
  useEffect(() => {
    setStored((current) => (current.principal === principal ? current : read(principal)));
  }, [principal]);
  const update = useCallback(
    (mutate: (current: Snapshot) => Snapshot) => {
      setStored((previous) => {
        const next = mutate(previous.principal === principal ? previous : read(principal));
        try {
          localStorage.setItem(storageKey(principal), JSON.stringify({ mode: next.mode, showMetrics: false, expansions: next.expansions }));
        } catch {
          /* Remains usable in memory. */
        }
        return next;
      });
    },
    [principal],
  );
  const setShowMetrics = useCallback((_showMetrics: boolean) => update((current) => ({ ...current, showMetrics: false })), [update]);
  const setMode = useCallback((mode: ActivityPresentationMode) => update((current) => ({ ...current, mode })), [update]);
  const setExpansions = useCallback(
    (values: Record<string, boolean>) => update((current) => ({ ...current, expansions: { ...current.expansions, ...values } })),
    [update],
  );
  const value = useMemo(
    () => ({ showMetrics: snapshot.showMetrics, setShowMetrics, mode: snapshot.mode, expansions: snapshot.expansions, setMode, setExpansions }),
    [snapshot, setMode, setExpansions, setShowMetrics],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useConversationPresentation() {
  return useContext(Context);
}

export function usePresentationDisclosure(key: string | undefined, defaultOpen: boolean): [boolean, (open: boolean) => void] {
  const context = useConversationPresentation();
  const [local, setLocal] = useState<boolean | undefined>(undefined);
  const open = key && context ? (context.expansions[key] ?? defaultOpen) : (local ?? defaultOpen);
  const setOpen = (value: boolean) => {
    if (key && context) context.setExpansions({ [key]: value });
    else setLocal(value);
  };
  return [open, setOpen];
}
