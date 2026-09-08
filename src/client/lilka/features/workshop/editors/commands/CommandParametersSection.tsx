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
        title="Entrada textual"
        description="O comando recebe o texto informado no Work. Parâmetros estruturados não estão disponíveis nesta versão; edite o template em Implementação."
        density="panel"
        actions={onNavigate ? [{ label: 'Abrir Implementação', onClick: () => onNavigate('implementation') }] : undefined}
      />
    </div>
  );
}
