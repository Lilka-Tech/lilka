import { Button } from '@/client/lilka/components/atoms/Button';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { Grid } from '@/client/lilka/components/ui/layout';

type Lab = { id: string; name: string; description?: string | null; status: string; sourceCount: number };
export function KnowledgeLabBindings({
  projectId,
  labs,
  selectedIds,
  loading,
  failed,
  retry,
  onChange,
}: {
  projectId?: string | null;
  labs: Lab[];
  selectedIds: string[];
  loading: boolean;
  failed: boolean;
  retry: () => void;
  onChange: (ids: string[]) => void;
}) {
  const visibleLabs = labs.filter((lab) => lab.status === 'active' || selectedIds.includes(lab.id));
  if (!projectId) return <InlineStatus tone="warning">{uiText('console.assign.this.agent.to.a.project.to.link.knowledge.ccb3ad')}</InlineStatus>;
  if (loading) return <InlineStatus>{uiText('console.loading.knowledge.labs.fc4d5f')}</InlineStatus>;
  if (failed)
    return (
      <InlineStatus tone="warning">
        {uiText('console.could.not.load.knowledge.labs.235c8a')} <Button onClick={retry}>{uiText('components.try.again.04fc24')}</Button>
      </InlineStatus>
    );
  if (!visibleLabs.length)
    return (
      <EmptyState
        icon="Sparkles"
        title={uiText('console.no.knowledge.labs.ed5c9f')}
        description={uiText('console.create.a.knowledge.lab.in.this.project.before.linking.7b461c')}
        density="panel"
      />
    );
  return (
    <Grid gap={12}>
      {visibleLabs.map((lab) => {
        const selected = selectedIds.includes(lab.id);
        const archived = lab.status !== 'active';
        const name = `${lab.name}${archived ? uiText('console.archived.no.retrieval.478927') : ''}`;
        // Each bound lab only exposes the search tool — it is never auto-injected. Make that explicit.
        const help = [
          lab.description || uiText('console.no.description.583d8a'),
          `${lab.sourceCount} ${uiText('components.sources.9d9395')}`,
          archived ? uiText('console.uncheck.to.unlink.2f21ec') : uiText('console.automatic.retrieval.d14da3'),
        ].join(' · ');
        return (
          <Toggle
            key={lab.id}
            on={selected}
            label={name}
            helpText={help}
            ariaLabel={lab.name}
            onChange={() => onChange(selected ? selectedIds.filter((id) => id !== lab.id) : [...selectedIds, lab.id])}
          />
        );
      })}
    </Grid>
  );
}
