import { type CSSProperties, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { trpc } from '@/client/lilka/service';
import { BoardTaskStatus } from '@/server/shared/enums/board/board-task-status.enum';
import { useActiveProject } from '../contexts/ActiveProjectContext';
import { useBoardTasks } from '../hooks/useBoardTasks';

const COLUMNS: { status: BoardTaskStatus; label: string }[] = [
  { status: BoardTaskStatus.PENDING, label: 'Pendente' },
  { status: BoardTaskStatus.AWAITING_VALIDATION, label: 'Aguardando Validação' },
  { status: BoardTaskStatus.DONE, label: 'Finalizada' },
];

const wrap: CSSProperties = { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', padding: 16, gap: 12 };
const header: CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'space-between' };
const board: CSSProperties = { flex: 1, display: 'flex', gap: 12, minHeight: 0, overflow: 'auto' };
const col: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  background: 'var(--lk-panel)',
  borderRadius: 8,
  padding: 10,
  border: '1px solid var(--lk-border)',
};
const colTitle: CSSProperties = { fontSize: 13, fontWeight: 600, color: 'var(--lk-fg-2)', marginBottom: 4 };
const card: CSSProperties = {
  background: 'var(--lk-bg)',
  borderRadius: 6,
  padding: 10,
  border: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
};
const cardTitle: CSSProperties = { fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)' };
const cardDesc: CSSProperties = { fontSize: 12, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
const actions: CSSProperties = { display: 'flex', gap: 4, flexWrap: 'wrap' };
const formStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  padding: 12,
  background: 'var(--lk-panel)',
  borderRadius: 8,
  border: '1px solid var(--lk-border)',
};
const input: CSSProperties = {
  padding: '6px 8px',
  borderRadius: 4,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
  fontSize: 13,
};

export function ProjectBoardView() {
  const { projectId } = useActiveProject();
  const { tasks, isLoading, create, updateStatus, dispatch } = useBoardTasks(projectId);
  const agencies = trpc.agencyRouter.queryAgencies.useQuery();

  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [dispatchingId, setDispatchingId] = useState<string | null>(null);
  const [selectedAgency, setSelectedAgency] = useState('');

  const handleCreate = () => {
    if (!title.trim()) return;
    create.mutate({ projectId, title: title.trim(), description: desc.trim() || undefined });
    setTitle('');
    setDesc('');
    setShowForm(false);
  };

  const handleDispatch = (taskId: string) => {
    if (!selectedAgency) return;
    dispatch.mutate({ id: taskId, agencyId: selectedAgency });
    setDispatchingId(null);
    setSelectedAgency('');
  };

  if (isLoading)
    return (
      <div style={wrap}>
        <EmptyState icon="Flag" title="Board" description="Carregando..." density="fill" />
      </div>
    );

  return (
    <div style={wrap}>
      <div style={header}>
        <span style={{ fontSize: 16, fontWeight: 700, color: 'var(--lk-fg)' }}>Board</span>
        <Button size="sm" variant="accent" onClick={() => setShowForm(!showForm)}>
          + Nova tarefa
        </Button>
      </div>

      {showForm && (
        <div style={formStyle}>
          <input style={input} placeholder="Título" value={title} onChange={(e) => setTitle(e.target.value)} />
          <textarea
            style={{ ...input, resize: 'vertical', minHeight: 48 }}
            placeholder="Descrição (opcional)"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
          />
          <div style={{ display: 'flex', gap: 8 }}>
            <Button size="sm" variant="primary" onClick={handleCreate}>
              Criar
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setShowForm(false)}>
              Cancelar
            </Button>
          </div>
        </div>
      )}

      <div style={board}>
        {COLUMNS.map(({ status, label }) => (
          <div key={status} style={col}>
            <span style={colTitle}>{label}</span>
            {tasks
              .filter((t) => t.status === status)
              .map((t) => (
                <div key={t.id} style={card}>
                  <span style={cardTitle}>{t.title}</span>
                  {t.description && <span style={cardDesc}>{t.description}</span>}
                  {status === 'pending' && (
                    <div style={actions}>
                      {dispatchingId === t.id ? (
                        <>
                          <select style={{ ...input, flex: 1 }} value={selectedAgency} onChange={(e) => setSelectedAgency(e.target.value)}>
                            <option value="">Selecionar agência</option>
                            {(agencies.data ?? []).map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name}
                              </option>
                            ))}
                          </select>
                          <Button size="sm" variant="primary" onClick={() => handleDispatch(t.id)}>
                            OK
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setDispatchingId(null)}>
                            ✕
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button size="sm" variant="ghost" onClick={() => setDispatchingId(t.id)}>
                            Despachar
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => updateStatus.mutate({ id: t.id, status: BoardTaskStatus.DONE })}>
                            Concluir
                          </Button>
                        </>
                      )}
                    </div>
                  )}
                  {status === 'awaiting_validation' && (
                    <div style={actions}>
                      <Button size="sm" variant="primary" onClick={() => updateStatus.mutate({ id: t.id, status: BoardTaskStatus.DONE })}>
                        Validar
                      </Button>
                    </div>
                  )}
                </div>
              ))}
          </div>
        ))}
      </div>
    </div>
  );
}
