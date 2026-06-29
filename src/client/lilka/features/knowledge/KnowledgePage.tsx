import { useState } from 'react';
import { trpc } from '@/client/lilka/service';
import { KnowledgeBaseDetail } from './KnowledgeBaseDetail';

export function KnowledgePage() {
  const [selectedBaseId, setSelectedBaseId] = useState<string | null>(null);
  const { data: knowledgeBases, isLoading } = trpc.knowledgeRouter.queryKnowledgeBases.useQuery();
  const utils = trpc.useUtils();
  const createMutation = trpc.knowledgeRouter.createKnowledgeBase.useMutation({
    onSuccess: () => utils.knowledgeRouter.queryKnowledgeBases.invalidate()
  });

  const handleCreate = async () => {
    const name = prompt('Nome da base de conhecimento:');
    if (!name) return;
    const base = await createMutation.mutateAsync({ name, description: '' });
    setSelectedBaseId(base.id);
  };

  if (selectedBaseId) {
    return <KnowledgeBaseDetail baseId={selectedBaseId} onBack={() => setSelectedBaseId(null)} />;
  }

  return (
    <div style={{ padding: 24, flex: 1, overflow: 'auto' }}>
      <div style={{ fontSize: 24, fontWeight: 700, marginBottom: 8 }}>Bases de Conhecimento</div>
      <div style={{ fontSize: 14, color: 'var(--lk-fg-2)', marginBottom: 24 }}>Gerencie suas bases de conhecimento</div>
      <button onClick={handleCreate} style={{ marginBottom: 16 }}>Criar Nova Base</button>
      {isLoading ? (
        <div>Carregando...</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {knowledgeBases?.map(base => (
            <div key={base.id} style={{ padding: 16, border: '1px solid var(--lk-border)', borderRadius: 8 }}>
              <h3 style={{ margin: '0 0 8px 0' }}>{base.name}</h3>
              <p style={{ margin: '0 0 16px 0', fontSize: 14 }}>{base.description}</p>
              <button onClick={() => setSelectedBaseId(base.id)}>Ver Detalhes</button>
            </div>
          ))}
          {knowledgeBases?.length === 0 && <div>Nenhuma base encontrada.</div>}
        </div>
      )}
    </div>
  );
}
