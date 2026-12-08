import type { CSSProperties } from 'react';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { Panel } from '@/client/lilka/components/ui/panel';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';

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

interface AgencyVariablesSectionProps {
  agency: AgencyResponse;
  onNavigate?: (section: string) => void;
}

/**
 * Agency Variables section. Shows configurable variables for the agency workflow.
 */
export function AgencyVariablesSection({ agency, onNavigate }: AgencyVariablesSectionProps) {
  // Variables are part of agency configuration
  const variables = (agency as AgencyResponse & { variables?: Record<string, unknown> }).variables;
  const entries = variables ? Object.entries(variables) : [];

  if (entries.length === 0) {
    return (
      <div style={rootStyle}>
        <EmptyState
          icon="Settings"
          title={uiText('workshop.global.variables.unavailable.79bb8a')}
          description={uiText('workshop.this.version.has.no.agency.global.variables.editor.open.3c2de7')}
          actions={onNavigate ? [{ label: uiText('workshop.open.workflow.4f229d'), onClick: () => onNavigate('flow') }] : undefined}
          density="panel"
        />
      </div>
    );
  }

  return (
    <div style={rootStyle}>
      <Text as="h2" size={14} weight={700} tone="secondary" style={{ margin: 0 }}>
        {uiText('workshop.variables.7aa87c')} {entries.length}
      </Text>
      {entries.map(([key, value]) => (
        <Panel key={key} as="div" radius={8} style={{ padding: '12px 16px' }}>
          <Text as="div" size={12} weight={600} tone="default">
            {key}
          </Text>
          <Text as="div" size={11} tone="muted" style={{ marginTop: 2 }}>
            {typeof value === 'string' ? value : JSON.stringify(value)}
          </Text>
        </Panel>
      ))}
    </div>
  );
}
