import { useState } from 'react';
import { trpc } from '@/client/lilka/service';

export function KnowledgeSearchPreview({ baseId }: { baseId: string }) {
  const [query, setQuery] = useState('');
  const { data: results, isLoading } = trpc.knowledgeRouter.searchKnowledge.useQuery(
    { knowledgeBaseIds: [baseId], query },
    { enabled: query.length > 2 }
  );

  return (
    <div style={{ padding: 16, border: '1px solid var(--lk-border)', borderRadius: 8 }}>
      <h3 style={{ margin: '0 0 16px 0' }}>Preview de Busca</h3>
      <input 
        placeholder="Buscar na base..." 
        value={query} 
        onChange={e => setQuery(e.target.value)}
        style={{ width: '100%', marginBottom: 16, padding: '8px', borderRadius: 4, border: '1px solid var(--lk-border)', background: 'var(--lk-bg)', boxSizing: 'border-box' }}
      />
      {isLoading && query.length > 2 && <div style={{ marginBottom: 16 }}>Buscando...</div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {results?.map((res, i) => (
          <div key={i} style={{ padding: 8, background: 'var(--lk-bg-surface)', borderRadius: 4 }}>
            <div style={{ fontSize: 13, lineHeight: 1.4 }}>{res.content}</div>
          </div>
        ))}
        {results?.length === 0 && query.length > 2 && !isLoading && (
          <div style={{ fontSize: 13, color: 'var(--lk-fg-2)' }}>Nenhum resultado encontrado.</div>
        )}
      </div>
    </div>
  );
}
