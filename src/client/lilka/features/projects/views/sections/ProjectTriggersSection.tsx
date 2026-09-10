import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { TriggersView } from '@/client/lilka/features/console/views/TriggersView';
import { t as uiText } from '@/client/lilka/i18n';
import { HarnessSection } from '../../components/HarnessSection';

export function ProjectTriggersSection() {
  const [searchParams] = useSearchParams();
  const initialTriggerId = searchParams.get('trigger');
  const [actionsTarget, setActionsTarget] = useState<HTMLDivElement | null>(null);

  return (
    <HarnessSection
      id="harness-triggers"
      variant="panel"
      icon="Bolt"
      title="Triggers"
      description={uiText('projects.file.and.cron.triggers.0cbdab')}
      actions={<div ref={setActionsTarget} style={{ display: 'contents' }} />}
    >
      <TriggersView embedded initialTriggerId={initialTriggerId} headerActionsTarget={actionsTarget} />
    </HarnessSection>
  );
}
