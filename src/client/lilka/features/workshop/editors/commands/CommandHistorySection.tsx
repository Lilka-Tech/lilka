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

interface CommandHistorySectionProps {
  command: CommandData;
}

/**
 * Command History section. Shows execution history for the command.
 */
export function CommandHistorySection({ command: _command }: CommandHistorySectionProps) {
  return (
    <div style={rootStyle}>
      <EmptyState icon="Clock" title="Histórico do comando" description="O histórico de execuções deste comando aparecerá aqui." density="panel" />
    </div>
  );
}
