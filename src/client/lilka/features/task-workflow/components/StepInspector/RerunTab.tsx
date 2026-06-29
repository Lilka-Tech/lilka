import type React from 'react';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';

export interface RerunTabProps {
  step: StepResponse;
}

export const RerunTab: React.FC<RerunTabProps> = ({ step }) => {
  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', flex: 1, overflowY: 'auto' }}>
      <EmptyState icon="Refresh" title="Rerun" description="Esta funcionalidade será implementada em breve." />
    </div>
  );
};
