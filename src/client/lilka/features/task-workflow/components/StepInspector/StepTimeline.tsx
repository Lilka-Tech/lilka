import type React from 'react';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';

export interface StepTimelineProps {
  step: StepResponse;
}

export const StepTimeline: React.FC<StepTimelineProps> = ({ step }) => {
  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', flex: 1, overflowY: 'auto' }}>
      <EmptyState icon="List" title="Timeline" description="Esta funcionalidade será implementada em breve." />
    </div>
  );
};
