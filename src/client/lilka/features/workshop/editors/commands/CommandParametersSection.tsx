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
}

/**
 * Command Parameters section. Shows configurable parameters.
 */
export function CommandParametersSection({ command: _command }: CommandParametersSectionProps) {
  return (
    <div style={rootStyle}>
      <EmptyState icon="Settings" title="Parâmetros do comando" description="Configure os parâmetros aceitos por este comando." density="panel" />
    </div>
  );
}
