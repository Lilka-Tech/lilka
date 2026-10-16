import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';

/**
 * Host for the chat conversation index inside the Work surface. The right side
 * panel ({@link WorkspaceFilesPanel}) owns the `conversations` section and
 * publishes its body element here; {@link ChatPage} (placement `'external'`)
 * portals its shell-less conversation list into that element. This keeps a
 * SINGLE source of conversation state (ChatPage) while letting the list live
 * visually inside the "Visão do painel lateral" panel — no duplicated queries,
 * selection, or draft state.
 */
type WorkConversationIndexHostContextValue = {
  hostEl: HTMLDivElement | null;
  setHostEl: (node: HTMLDivElement | null) => void;
};

const WorkConversationIndexHostContext = createContext<WorkConversationIndexHostContextValue | null>(null);

export function WorkConversationIndexHostProvider({ children }: { children: ReactNode }) {
  const [hostEl, setHostElState] = useState<HTMLDivElement | null>(null);
  const setHostEl = useCallback((node: HTMLDivElement | null) => setHostElState(node), []);
  const value = useMemo(() => ({ hostEl, setHostEl }), [hostEl, setHostEl]);
  return <WorkConversationIndexHostContext.Provider value={value}>{children}</WorkConversationIndexHostContext.Provider>;
}

export function useWorkConversationIndexHost(): WorkConversationIndexHostContextValue | null {
  return useContext(WorkConversationIndexHostContext);
}
