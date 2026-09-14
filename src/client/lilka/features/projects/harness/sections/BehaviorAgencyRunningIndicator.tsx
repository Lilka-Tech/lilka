import { useMemo } from 'react';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

type BehaviorAgencyRunningIndicatorProps = {
  agencyId?: string | null;
  label: string;
};

export function BehaviorAgencyRunningIndicator({ agencyId, label }: BehaviorAgencyRunningIndicatorProps) {
  const tasksQuery = trpc.taskRouter.queryTasksByAgency.useQuery(
    { agencyId: agencyId ?? '', limit: 20 },
    {
      enabled: Boolean(agencyId),
      refetchInterval: (query) => {
        const active = (query.state.data ?? []).some((task) => task.status === 'pending' || task.status === 'running');
        return active ? 3000 : 15_000;
      },
    },
  );

  const activeCount = useMemo(
    () => (tasksQuery.data ?? []).filter((task) => task.status === 'pending' || task.status === 'running').length,
    [tasksQuery.data],
  );

  if (!agencyId || activeCount === 0) return null;

  return (
    <InlineStatus tone="info" compact role="status">
      {activeCount === 1
        ? uiText('projects.behavior.agency.running.a1c036', { label })
        : uiText('projects.behavior.agency.running.plural.a1c037', { label, count: activeCount })}
    </InlineStatus>
  );
}
