import { Button } from '@/client/lilka/components/atoms/Button';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';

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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {visibleLabs.map((lab) => {
        const selected = selectedIds.includes(lab.id);
        return (
          <label
            key={lab.id}
            style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: 10, border: '1px solid var(--lk-border)', borderRadius: 8 }}
          >
            <input
              type="checkbox"
              checked={selected}
              onChange={() => onChange(selected ? selectedIds.filter((id) => id !== lab.id) : [...selectedIds, lab.id])}
            />
            <span style={{ minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: 12, fontWeight: 700 }}>
                {lab.name}
                {lab.status !== 'active' ? uiText('console.archived.no.retrieval.478927') : ''}
              </span>
              <span style={{ display: 'block', fontSize: 10.5, color: 'var(--lk-fg-3)', marginTop: 2 }}>
                {lab.description || uiText('console.no.description.583d8a')} · {lab.sourceCount} {uiText('components.sources.9d9395')}
                {lab.status === 'active' ? uiText('console.automatic.retrieval.d14da3') : uiText('console.uncheck.to.unlink.2f21ec')}
              </span>
            </span>
          </label>
        );
      })}
    </div>
  );
}
