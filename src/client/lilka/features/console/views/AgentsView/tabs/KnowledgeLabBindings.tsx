import { Button } from '@/client/lilka/components/atoms/Button';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';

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
  if (!projectId) return <InlineStatus tone="warning">Defina este agente como pertencente a um projeto para vincular Knowledge Labs.</InlineStatus>;
  if (loading) return <InlineStatus>Carregando Knowledge Labs...</InlineStatus>;
  if (failed)
    return (
      <InlineStatus tone="warning">
        Não foi possível carregar Knowledge Labs. <Button onClick={retry}>Tentar novamente</Button>
      </InlineStatus>
    );
  if (!visibleLabs.length)
    return <EmptyState icon="Sparkles" title="Nenhum Knowledge Lab" description="Crie um Knowledge Lab neste projeto antes de vinculá-lo." density="panel" />;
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
                {lab.status !== 'active' ? ' · Arquivado (sem recuperação)' : ''}
              </span>
              <span style={{ display: 'block', fontSize: 10.5, color: 'var(--lk-fg-3)', marginTop: 2 }}>
                {lab.description || 'Sem descrição'} · {lab.sourceCount} fontes
                {lab.status === 'active' ? ' · retrieval automático' : ' · desmarque para remover o vínculo'}
              </span>
            </span>
          </label>
        );
      })}
    </div>
  );
}
