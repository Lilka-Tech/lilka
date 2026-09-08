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
        title="Execução manual"
        description="Execute este comando pelo seletor / no Work do projeto. Agendamento próprio do comando não está disponível nesta versão."
        density="panel"
        actions={onNavigate ? [{ label: 'Abrir Implementação', onClick: () => onNavigate('implementation') }] : undefined}
      />
    </div>
  );
}
