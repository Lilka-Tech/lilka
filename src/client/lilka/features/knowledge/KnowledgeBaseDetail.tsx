import { trpc } from '@/client/lilka/service';
import { KnowledgeSourceAdder } from './KnowledgeSourceAdder';
import { KnowledgeDocumentList } from './KnowledgeDocumentList';
import { KnowledgeSearchPreview } from './KnowledgeSearchPreview';

export function KnowledgeBaseDetail({ baseId, onBack }: { baseId: string; onBack: () => void }) {
  const { data: base } = trpc.knowledgeRouter.queryKnowledgeBaseById.useQuery({ id: baseId });

  if (!base) return <div>Carregando...</div>;

  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 24 }}>
      <div>
        <button onClick={onBack} style={{ marginBottom: 16 }}>← Voltar</button>
        <h2 style={{ margin: '0 0 8px 0' }}>{base.name}</h2>
        <p style={{ margin: 0, fontSize: 14 }}>{base.description}</p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          <KnowledgeSourceAdder baseId={baseId} />
          <KnowledgeDocumentList baseId={baseId} />
        </div>
        <div>
          <KnowledgeSearchPreview baseId={baseId} />
        </div>
      </div>
    </div>
  );
}
