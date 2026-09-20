import type { CSSProperties } from 'react';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { t as uiText } from '@/client/lilka/i18n';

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

type CommandData = { id: string; name: string; description?: string | null; inputTemplate?: string | null };

interface CommandParametersSectionProps {
  command: CommandData;
  onNavigate?: (section: string) => void;
}

/**
 * Command Parameters section. Shows configurable parameters.
 */
export function CommandParametersSection({ command: _command, onNavigate }: CommandParametersSectionProps) {
  return (
    <div style={rootStyle}>
      <EmptyState
        icon="Settings"
        title={uiText('workshop.text.input.022b02')}
        description={uiText('workshop.the.command.receives.the.text.entered.in.work.structured.ae5079')}
        density="panel"
        actions={onNavigate ? [{ label: uiText('workshop.open.implementation.1a28de'), onClick: () => onNavigate('implementation') }] : undefined}
      />
    </div>
  );
}
