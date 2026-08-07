import type { CSSProperties } from 'react';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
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

interface AgencyRulesSectionProps {
  agency: AgencyResponse;
}

/**
 * Agency Rules section. Shows business rules and constraints for the agency workflow.
 */
export function AgencyRulesSection({ agency: _agency }: AgencyRulesSectionProps) {
  return (
    <div style={rootStyle}>
      <EmptyState icon="Flag" title="Regras da agência" description="Defina regras de execução, limites e condições para o workflow." density="panel" />
    </div>
  );
}
