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
      <h2 style={{ fontSize: 14, fontWeight: 700, color: 'var(--lk-fg-2)', margin: 0 }}>
        {uiText('workshop.variables.7aa87c')} {entries.length}
      </h2>
      {entries.map(([key, value]) => (
        <div
          key={key}
          style={{
            border: '1px solid var(--lk-border)',
            borderRadius: 8,
            background: 'var(--lk-panel)',
            padding: '12px 16px',
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--lk-fg)' }}>{key}</div>
          <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginTop: 2 }}>{typeof value === 'string' ? value : JSON.stringify(value)}</div>
        </div>
      ))}
    </div>
  );
}
