import { type ReactNode, useCallback, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { TriggersView } from '@/client/lilka/features/console/views/TriggersView';
import { HarnessSection } from '../../components/HarnessSection';

export function ProjectTriggersSection() {
  const [searchParams] = useSearchParams();
  const initialTriggerId = searchParams.get('trigger');
  const [actions, setActions] = useState<ReactNode>(null);
  const handleRegisterActions = useCallback((nextActions: ReactNode | null) => {
    setActions(nextActions);
  }, []);

  return (
    <HarnessSection id="harness-triggers" variant="panel" icon="Bolt" title="Triggers" description="Disparos por arquivo e cron." actions={actions}>
      <TriggersView embedded initialTriggerId={initialTriggerId} onRegisterActions={handleRegisterActions} />
    </HarnessSection>
  );
}
