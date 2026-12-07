import type React from 'react';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { t as uiText } from '@/client/lilka/i18n';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import { Stack } from '@/client/lilka/components/ui/layout';

export interface RerunTabProps {
  step: StepResponse;
}

export const RerunTab: React.FC<RerunTabProps> = () => {
  return (
    <Stack padding={16} style={{ flex: 1, overflowY: 'auto' }}>
      <EmptyState icon="Refresh" title="Rerun" description={uiText('task-workflow.this.feature.will.be.implemented.soon.2334c1')} />
    </Stack>
  );
};
