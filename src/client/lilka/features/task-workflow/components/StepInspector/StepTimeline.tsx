import type React from 'react';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { t as uiText } from '@/client/lilka/i18n';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';

export interface StepTimelineProps {
  step: StepResponse;
}

export const StepTimeline: React.FC<StepTimelineProps> = () => {
  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', flex: 1, overflowY: 'auto' }}>
      <EmptyState icon="List" title="Timeline" description={uiText('task-workflow.this.feature.will.be.implemented.soon.2334c1')} />
    </div>
  );
};
