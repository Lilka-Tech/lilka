import { useSearchParams } from 'react-router-dom';
import { TriggersView } from '@/client/lilka/features/console/views/TriggersView';

/**
 * Inner content for the Triggers harness section.
 * Renders TriggersView directly — HarnessContentShell provides the outer card/header.
 *
 * Note: The original ProjectTriggersSection passed dynamic actions to HarnessSection's header.
 * In the new layout, HarnessContentShell accepts `headerActions` at a higher level.
 * For now, the triggers actions are rendered inline by TriggersView itself.
 */
export function HarnessTriggersContent() {
  const [searchParams] = useSearchParams();
  const initialTriggerId = searchParams.get('trigger');

  return <TriggersView embedded initialTriggerId={initialTriggerId} />;
}
