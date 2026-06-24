import { trpc } from '@/client/lilka/service';

interface KnowledgeBaseSelectorProps {
  value: string[];
  onChange: (value: string[]) => void;
}

export function KnowledgeBaseSelector({ value, onChange }: KnowledgeBaseSelectorProps) {
  const { data: bases, isLoading } = trpc.knowledgeRouter.queryKnowledgeBases.useQuery();

  const toggle = (id: string) => {
    if (value.includes(id)) {
      onChange(value.filter(v => v !== id));
    } else {
      onChange([...value, id]);
    }
  };

  if (isLoading) return <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Carregando bases...</div>;
  if (!bases || bases.length === 0) return <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Nenhuma base disponível.</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {bases.map(base => (
        <label key={base.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
          <input 
            type="checkbox" 
            checked={value.includes(base.id)} 
            onChange={() => toggle(base.id)} 
            style={{ margin: 0, cursor: 'pointer' }}
          />
          {base.name}
        </label>
      ))}
    </div>
  );
}
