import { useEffect, useState } from 'react';

/** Compact view keeps panels mounted and leaves the saved desktop layout intact. */
export function useCompactConversationPanels() {
  const [compact, setCompact] = useState(() => window.matchMedia('(max-width: 760px)').matches);
  const [panelsVisible, setPanelsVisible] = useState(false);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 760px)');
    const update = () => {
      setCompact(media.matches);
      setPanelsVisible(false);
    };
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return { compact, panelsVisible, togglePanels: () => setPanelsVisible((value) => !value) };
}
