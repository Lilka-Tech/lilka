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
        title="Permissões específicas indisponíveis"
        description="Não há configuração de permissões por comando nesta versão. Esta tela não adiciona regras de acesso à execução ou edição."
        density="panel"
        actions={onNavigate ? [{ label: 'Abrir Implementação', onClick: () => onNavigate('implementation') }] : undefined}
      />
    </div>
  );
}
