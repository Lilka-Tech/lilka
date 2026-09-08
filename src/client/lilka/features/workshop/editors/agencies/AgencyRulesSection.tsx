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
  onNavigate?: (section: string) => void;
}

/**
 * Agency Rules section. Shows business rules and constraints for the agency workflow.
 */
export function AgencyRulesSection({ agency: _agency, onNavigate }: AgencyRulesSectionProps) {
  return (
    <div style={rootStyle}>
      <EmptyState
        icon="Flag"
        title="Regras globais indisponíveis"
        description="Não há um editor de regras globais da agência nesta versão. Abra o Fluxo para configurar os passos e suas condições de execução."
        actions={onNavigate ? [{ label: 'Abrir Fluxo', onClick: () => onNavigate('flow') }] : undefined}
        density="panel"
      />
    </div>
  );
}
