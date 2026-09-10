import { useMemo } from 'react';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { ResourceEditorShell } from '../../ResourceEditorShell';
import { COMMAND_SECTIONS } from '../../workshop.types';
import { CommandHistorySection } from './CommandHistorySection';
import { CommandImplementationSection } from './CommandImplementationSection';
import { CommandOverviewSection } from './CommandOverviewSection';
import { CommandParametersSection } from './CommandParametersSection';
import { CommandPermissionsSection } from './CommandPermissionsSection';
import { CommandTriggerSection } from './CommandTriggerSection';

interface CommandEditorShellProps {
  commandId: string;
  section: string;
  onSectionChange: (section: string) => void;
  projectId: string;
  toast: { showSuccess: (msg: string) => void; showInfo: (msg: string) => void };
}

type CommandData = { id: string; name: string; description?: string | null; inputTemplate?: string | null };

export function CommandEditorShell({ commandId, section, onSectionChange, projectId, toast }: CommandEditorShellProps) {
  const commandsQuery = trpc.commandRouter.queryCommands.useQuery({ projectId }, { staleTime: 10_000 });
  const command = useMemo(() => (commandsQuery.data as CommandData[] | undefined)?.find((c) => c.id === commandId), [commandsQuery.data, commandId]);

  if (commandsQuery.isLoading && !command) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--lk-bg-2)' }}>
        <InlineStatus icon="Refresh">{uiText('workshop.loading.command.21626c')}</InlineStatus>
      </div>
    );
  }

  if (commandsQuery.isError && !command) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--lk-bg-2)' }}>
        <EmptyState
          icon="X"
          title={uiText('workshop.failed.to.load.command.12b964')}
          description={commandsQuery.error?.message ?? uiText('components.try.again.7f7abc')}
          tone="error"
          density="fill"
          actions={[{ label: uiText('components.try.again.04fc24'), onClick: () => void commandsQuery.refetch() }]}
        />
      </div>
    );
  }

  if (!command) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--lk-bg-2)' }}>
        <EmptyState
          icon="Terminal"
          title={uiText('workshop.command.not.found.02b28a')}
          description={uiText('components.the.command.may.have.been.removed.8ef494')}
          density="fill"
        />
      </div>
    );
  }

  const validSection = COMMAND_SECTIONS.some((s) => s.id === section) ? section : 'overview';

  return (
    <ResourceEditorShell
      resourceType="commands"
      resourceName={command.name}
      resourceDescription={command.description}
      sections={COMMAND_SECTIONS}
      activeSection={validSection}
      onSectionChange={onSectionChange}
    >
      <CommandSectionContent command={command} section={validSection} onSectionChange={onSectionChange} projectId={projectId} toast={toast} />
    </ResourceEditorShell>
  );
}

function CommandSectionContent({
  command,
  section,
  onSectionChange,
  projectId,
  toast,
}: {
  command: CommandData;
  section: string;
  onSectionChange: (s: string) => void;
  projectId: string;
  toast: { showSuccess: (msg: string) => void; showInfo: (msg: string) => void };
}) {
  switch (section) {
    case 'overview':
      return <CommandOverviewSection command={command} onNavigate={onSectionChange} />;
    case 'trigger':
      return <CommandTriggerSection command={command} onNavigate={onSectionChange} />;
    case 'implementation':
      return <CommandImplementationSection command={command} projectId={projectId} toast={toast} />;
    case 'parameters':
      return <CommandParametersSection command={command} onNavigate={onSectionChange} />;
    case 'permissions':
      return <CommandPermissionsSection command={command} onNavigate={onSectionChange} />;
    case 'history':
      return <CommandHistorySection command={command} />;
    default:
      return <CommandOverviewSection command={command} onNavigate={onSectionChange} />;
  }
}
