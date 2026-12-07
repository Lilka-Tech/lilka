import type { CSSProperties } from 'react';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { t as uiText } from '@/client/lilka/i18n';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';
import { ConversationProcessingPanel } from './ConversationProcessingPanel';

const rootStyle: CSSProperties = {
  padding: 24,
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
  maxWidth: 'var(--lk-content-max)',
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
export function AgencyRulesSection({ agency, onNavigate }: AgencyRulesSectionProps) {
  if (agency.conversationProcessing && agency.projectId)
    return (
      <div style={rootStyle}>
        <ConversationProcessingPanel agency={agency} policy={agency.conversationProcessing} />
      </div>
    );
  return (
    <div style={rootStyle}>
      <EmptyState
        icon="Flag"
        title={uiText('workshop.global.rules.unavailable.4019b6')}
        description={uiText('workshop.this.version.has.no.agency.global.rules.editor.open.baa33f')}
        actions={onNavigate ? [{ label: uiText('workshop.open.workflow.4f229d'), onClick: () => onNavigate('flow') }] : undefined}
        density="panel"
      />
    </div>
  );
}
