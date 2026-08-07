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
}

/**
 * Command Trigger section. Configures how the command is triggered.
 */
export function CommandTriggerSection({ command: _command }: CommandTriggerSectionProps) {
  return (
    <div style={rootStyle}>
      <EmptyState icon="Zap" title="Trigger do comando" description="Configure como e quando o comando é disparado." density="panel" />
    </div>
  );
}
