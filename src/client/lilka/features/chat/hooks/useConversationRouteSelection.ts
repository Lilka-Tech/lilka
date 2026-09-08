import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

/** Keep a selected conversation addressable across reload and browser history. */
export function useConversationRouteSelection(setSelected: (id: string | null) => void) {
  const [params, setParams] = useSearchParams();
  return useCallback(
    (id: string | null, options: { replace?: boolean } = { replace: true }) => {
      setSelected(id);
      const next = new URLSearchParams(params);
      if (id) next.set('conversation', id);
      else next.delete('conversation');
      if (next.toString() !== params.toString()) setParams(next, options);
    },
    [params, setParams, setSelected],
  );
}
