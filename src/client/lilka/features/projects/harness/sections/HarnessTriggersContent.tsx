import { useSearchParams } from 'react-router-dom';
import { TriggersView } from '@/client/lilka/features/console/views/TriggersView';

interface HarnessTriggersContentProps {
  headerActionsTarget?: HTMLElement | null;
}

/**
 * Inner content for the Triggers harness section.
 * Renders TriggersView in embedded mode — HarnessContentShell provides the outer card/header.
 * Actions are rendered into the shell header through a portal so child state
 * never feeds a ReactNode back into parent state.
 */
export function HarnessTriggersContent({ headerActionsTarget }: HarnessTriggersContentProps) {
  const [searchParams] = useSearchParams();
  const initialTriggerId = searchParams.get('trigger');

  return <TriggersView embedded initialTriggerId={initialTriggerId} headerActionsTarget={headerActionsTarget} />;
}
