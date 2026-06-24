import { trpc } from '@/client/lilka/service';

export function KnowledgeDocumentList({ baseId }: { baseId: string }) {
  const { data: documents, isLoading } = trpc.knowledgeRouter.queryDocuments.useQuery({ knowledgeBaseId: baseId });

  if (isLoading) return <div>Carregando documentos...</div>;

  return (
    <div style={{ padding: 16, border: '1px solid var(--lk-border)', borderRadius: 8 }}>
      <h3 style={{ margin: '0 0 16px 0' }}>Documentos</h3>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {documents?.map(doc => (
          <div key={doc.id} style={{ padding: 8, background: 'var(--lk-bg-surface)', borderRadius: 4 }}>
            <div style={{ fontWeight: 600 }}>{doc.title}</div>
            <div style={{ fontSize: 12, color: 'var(--lk-fg-2)', marginTop: 4 }}>{doc.sourceType}: {doc.sourceUri}</div>
          </div>
        ))}
        {documents?.length === 0 && <div style={{ fontSize: 13, color: 'var(--lk-fg-2)' }}>Nenhum documento adicionado.</div>}
      </div>
    </div>
  );
}
