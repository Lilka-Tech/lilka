import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { TriggersView } from '@/client/lilka/features/console/views/TriggersView';

interface HarnessTriggersContentProps {
  onRegisterActions?: (actions: ReactNode | null) => void;
}

/**
 * Inner content for the Triggers harness section.
 * Renders TriggersView in embedded mode — HarnessContentShell provides the outer card/header.
 * Actions (save button) are registered to the shell header via onRegisterActions.
 */
export function HarnessTriggersContent({ onRegisterActions }: HarnessTriggersContentProps) {
  const [searchParams] = useSearchParams();
  const initialTriggerId = searchParams.get('trigger');

  return <TriggersView embedded initialTriggerId={initialTriggerId} onRegisterActions={onRegisterActions} />;
}
