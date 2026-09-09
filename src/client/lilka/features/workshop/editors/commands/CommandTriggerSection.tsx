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

interface CommandTriggerSectionProps {
  command: CommandData;
  onNavigate?: (section: string) => void;
}

/**
 * Command Trigger section. Configures how the command is triggered.
 */
export function CommandTriggerSection({ command: _command, onNavigate }: CommandTriggerSectionProps) {
  return (
    <div style={rootStyle}>
      <EmptyState
        icon="Settings"
        title={uiText('workshop.manual.execution.da439b')}
        description={uiText('workshop.run.this.command.through.the.selector.in.the.project.71f3da')}
        density="panel"
        actions={onNavigate ? [{ label: uiText('workshop.open.implementation.1a28de'), onClick: () => onNavigate('implementation') }] : undefined}
      />
    </div>
  );
}
