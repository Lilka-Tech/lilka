import type { CSSProperties } from 'react';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { t as uiText } from '@/client/lilka/i18n';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';

const rootStyle: CSSProperties = {
  padding: 24,
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
  maxWidth: 900,
  margin: '0 auto',
  width: '100%',
  boxSizing: 'border-box',
};

interface AgencyExecutionsSectionProps {
  agency: AgencyResponse;
}

/**
 * Agency Executions section. Shows execution history for the agency.
 */
export function AgencyExecutionsSection({ agency: _agency }: AgencyExecutionsSectionProps) {
  return (
    <div style={rootStyle}>
      <EmptyState
        icon="Play"
        title={uiText('workshop.agency.executions.06e774')}
        description={uiText('workshop.this.agency.s.execution.history.will.appear.here.383d8e')}
        density="panel"
      />
    </div>
  );
}
