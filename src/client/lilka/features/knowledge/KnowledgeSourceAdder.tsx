import { useState } from 'react';
import { trpc } from '@/client/lilka/service';

export function KnowledgeSourceAdder({ baseId }: { baseId: string }) {
  const [sourceType, setSourceType] = useState<'url' | 'file' | 'text'>('url');
  const [sourceUri, setSourceUri] = useState('');
  const [title, setTitle] = useState('');
  const utils = trpc.useUtils();
  const addMutation = trpc.knowledgeRouter.addDocument.useMutation({
    onSuccess: () => {
      utils.knowledgeRouter.queryDocuments.invalidate({ knowledgeBaseId: baseId });
      setSourceUri('');
      setTitle('');
    }
  });

  const handleAdd = async () => {
    if (!title || !sourceUri) return;
    await addMutation.mutateAsync({
      knowledgeBaseId: baseId,
      title,
      sourceType,
      sourceUri,
      content: ''
    });
  };

  return (
    <div style={{ padding: 16, border: '1px solid var(--lk-border)', borderRadius: 8 }}>
      <h3 style={{ margin: '0 0 16px 0' }}>Adicionar Fonte</h3>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <input 
          placeholder="Título" 
          value={title} 
          onChange={e => setTitle(e.target.value)} 
          style={{ padding: '8px', borderRadius: 4, border: '1px solid var(--lk-border)', background: 'var(--lk-bg)' }}
        />
        <select 
          value={sourceType} 
          onChange={e => setSourceType(e.target.value as any)}
          style={{ padding: '8px', borderRadius: 4, border: '1px solid var(--lk-border)', background: 'var(--lk-bg)' }}
        >
          <option value="url">URL</option>
          <option value="file">Arquivo</option>
          <option value="text">Texto</option>
        </select>
        <input 
          placeholder="URI ou Conteúdo" 
          value={sourceUri} 
          onChange={e => setSourceUri(e.target.value)} 
          style={{ padding: '8px', borderRadius: 4, border: '1px solid var(--lk-border)', background: 'var(--lk-bg)' }}
        />
        <button 
          onClick={handleAdd} 
          disabled={addMutation.isPending}
          style={{ padding: '8px', borderRadius: 4, background: 'var(--lk-accent)', color: 'var(--lk-bg)', border: 'none', cursor: 'pointer', marginTop: 8 }}
        >
          Adicionar
        </button>
      </div>
    </div>
  );
}
