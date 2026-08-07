import type { CSSProperties } from 'react';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';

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
}

/**
 * Command Permissions section. Configures who can execute the command.
 */
export function CommandPermissionsSection({ command: _command }: CommandPermissionsSectionProps) {
  return (
    <div style={rootStyle}>
      <EmptyState icon="Lock" title="Permissões do comando" description="Defina quem pode executar e modificar este comando." density="panel" />
    </div>
  );
}
