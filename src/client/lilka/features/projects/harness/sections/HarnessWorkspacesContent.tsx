import { useState, type CSSProperties } from 'react';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { useActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { trpc } from '@/client/lilka/service';

const cell: CSSProperties = { padding: '9px 12px', borderBottom: '1px solid var(--lk-border)', textAlign: 'left' };

export function HarnessWorkspacesContent() {
  const { projectId } = useActiveProject();
  const utils = trpc.useUtils();
  const [name, setName] = useState('');
  const roots = trpc.tigRouter.listRoots.useQuery(
    { projectId: projectId ?? '00000000-0000-0000-0000-000000000000' },
    { enabled: Boolean(projectId), refetchInterval: 10_000 },
  );
  const createRoot = trpc.tigRouter.createRoot.useMutation({
    onSuccess: async () => { setName(''); await utils.tigRouter.listRoots.invalidate({ projectId }); },
  });
  const archiveRoot = trpc.tigRouter.archiveRoot.useMutation({
    onSuccess: async () => { await utils.tigRouter.listRoots.invalidate({ projectId }); },
  });
  if (!projectId) return null;
  if (!roots.data?.length && !roots.isLoading)
    return (
      <EmptyState
        icon="Branch"
        title="TIG Roots"
        description="Crie uma Root para separar linhas de trabalho. Git, branches e remotos continuam livres dentro de cada sessão isolada."
        density="inline"
      />
    );
  return (
    <div style={{ padding: '0 4px 12px', overflow: 'auto' }}>
      <p style={{ color: 'var(--lk-fg-3)', fontSize: 12, margin: '0 0 12px' }}>
        TIG separa workspaces e preserva a autoria por chat/task. Commits, branches, merges e pushes pertencem ao Git real e não são controlados por esta tela.
      </p>
      <form onSubmit={(event) => { event.preventDefault(); if (name.trim()) createRoot.mutate({ projectId, name: name.trim() }); }} style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Nome da nova Root" aria-label="Nome da TIG Root" style={{ flex: 1 }} />
        <button type="submit" disabled={!name.trim() || createRoot.isPending}>Criar Root</button>
      </form>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
        <thead>
          <tr>
            <th style={cell}>Root</th>
            <th style={cell}>Estado TIG</th>
            <th style={cell}>Criada em</th>
            <th style={cell}>Ações</th>
          </tr>
        </thead>
        <tbody>
          {roots.data?.map((root) => (
            <tr key={root.id}>
              <td style={cell}>
                <strong>{root.name}</strong>
              </td>
              <td style={cell}>
                {root.status}
                {root.integrationError ? ` · ${root.integrationError}` : ''}
              </td>
              <td style={cell}>{new Date(root.createdAt).toLocaleString()}</td>
              <td style={cell}><button type="button" disabled={root.name === 'Principal' || archiveRoot.isPending} onClick={() => archiveRoot.mutate({ id: root.id })}>Arquivar</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
