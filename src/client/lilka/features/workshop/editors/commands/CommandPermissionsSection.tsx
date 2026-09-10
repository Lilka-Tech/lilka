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

interface CommandPermissionsSectionProps {
  command: CommandData;
  onNavigate?: (section: string) => void;
}

/**
 * Command Permissions section. Configures who can execute the command.
 */
export function CommandPermissionsSection({ command: _command, onNavigate }: CommandPermissionsSectionProps) {
  return (
    <div style={rootStyle}>
      <EmptyState
        icon="Settings"
        title={uiText('workshop.specific.permissions.unavailable.7fc5ab')}
        description={uiText('workshop.this.version.has.no.per.command.permission.settings.this.545a32')}
        density="panel"
        actions={onNavigate ? [{ label: uiText('workshop.open.implementation.1a28de'), onClick: () => onNavigate('implementation') }] : undefined}
      />
    </div>
  );
}
