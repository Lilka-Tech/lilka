import { type CSSProperties, useState } from 'react';
import { trpc } from '@/client/lilka/service';
import { useConversationTemplates } from '../hooks/useConversationTemplates';

const containerStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 12, padding: 16 };
const itemStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '8px 12px',
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg-2)',
};
const formStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 8, padding: 12, border: '1px solid var(--lk-border)', borderRadius: 6 };
const inputStyle: CSSProperties = {
  padding: '6px 8px',
  borderRadius: 4,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
  fontSize: 12.5,
};
const btnStyle: CSSProperties = {
  padding: '4px 10px',
  borderRadius: 4,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  cursor: 'pointer',
  fontSize: 12,
  color: 'var(--lk-fg)',
};

interface FormState {
  id?: string;
  name: string;
  description: string;
  agentId: string;
  starterPrompt: string;
}

const emptyForm: FormState = { name: '', description: '', agentId: '', starterPrompt: '' };

export function TemplateManager({ projectId }: { projectId: string }) {
  const { templates, isLoading, create, update, remove } = useConversationTemplates(projectId);
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const [form, setForm] = useState<FormState | null>(null);

  const handleSave = () => {
    if (!form?.name || !form.starterPrompt) return;
    if (form.id) {
      update.mutate({
        id: form.id,
        name: form.name,
        description: form.description || undefined,
        agentId: form.agentId || undefined,
        starterPrompt: form.starterPrompt,
      });
    } else {
      create.mutate({
        projectId,
        name: form.name,
        description: form.description || undefined,
        agentId: form.agentId || undefined,
        starterPrompt: form.starterPrompt,
      });
    }
    setForm(null);
  };

  if (isLoading) return <div style={{ padding: 16, color: 'var(--lk-fg-3)', fontSize: 12 }}>Carregando...</div>;

  return (
    <div style={containerStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--lk-fg)' }}>Templates</span>
        <button type="button" style={btnStyle} onClick={() => setForm(emptyForm)}>
          + Novo template
        </button>
      </div>

      {templates.map((t) => (
        <div key={t.id} style={itemStyle}>
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--lk-fg)' }}>{t.name}</div>
            {t.description && <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>{t.description}</div>}
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              style={btnStyle}
              onClick={() => setForm({ id: t.id, name: t.name, description: t.description ?? '', agentId: t.agentId ?? '', starterPrompt: t.starterPrompt })}
            >
              Editar
            </button>
            <button type="button" style={{ ...btnStyle, color: 'var(--lk-danger)' }} onClick={() => remove.mutate({ id: t.id })}>
              Excluir
            </button>
          </div>
        </div>
      ))}

      {form && (
        <div style={formStyle}>
          <input style={inputStyle} placeholder="Nome" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input
            style={inputStyle}
            placeholder="Descrição (opcional)"
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
          <select style={inputStyle} value={form.agentId} onChange={(e) => setForm({ ...form, agentId: e.target.value })}>
            <option value="">Sem agente</option>
            {(agentsQuery.data ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <textarea
            style={{ ...inputStyle, minHeight: 60, resize: 'vertical' }}
            placeholder="Prompt inicial"
            value={form.starterPrompt}
            onChange={(e) => setForm({ ...form, starterPrompt: e.target.value })}
          />
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" style={btnStyle} onClick={handleSave}>
              Salvar
            </button>
            <button type="button" style={btnStyle} onClick={() => setForm(null)}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
