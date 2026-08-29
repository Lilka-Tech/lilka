import { useState, type CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { trpc } from '@/client/lilka/service';

const cell: CSSProperties = { padding: '11px 12px', borderBottom: '1px solid var(--lk-border)', textAlign: 'left' };
const inputStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  height: 32,
  padding: '0 10px',
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-sm)',
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  font: '500 12px var(--lk-ff)',
};

const statusLabels: Record<string, string> = {
  active: 'Ativa',
  conflicted: 'Com conflito',
  failed: 'Com erro',
  archived: 'Arquivada',
};

function formatCreatedAt(value: string | Date): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Data indisponível';
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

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
  if (roots.isLoading) return <InlineStatus compact>Carregando TIG Roots…</InlineStatus>;
  if (roots.isError) return <InlineStatus tone="error" role="alert" title="Não foi possível carregar as TIG Roots">{roots.error.message}</InlineStatus>;
  if (!roots.data?.length && !roots.isLoading)
    return (
      <EmptyState
        icon="Branch"
        title="Nenhuma TIG Root disponível"
        description="Crie uma Root para separar uma linha de trabalho neste projeto."
        density="inline"
      />
    );
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
      <form onSubmit={(event) => { event.preventDefault(); if (name.trim()) createRoot.mutate({ projectId, name: name.trim() }); }} style={{ display: 'flex', gap: 8 }}>
        <input
          name="tig-root-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Ex.: Integração do checkout…"
          aria-label="Nome da nova TIG Root"
          autoComplete="off"
          style={inputStyle}
        />
        <Button type="submit" size="sm" disabled={!name.trim() || createRoot.isPending}>
          <Icon name="Plus" size="sm" /> {createRoot.isPending ? 'Criando…' : 'Criar Root'}
        </Button>
      </form>
      {createRoot.isError ? <InlineStatus tone="error" role="alert">{createRoot.error.message}</InlineStatus> : null}
      {archiveRoot.isError ? <InlineStatus tone="error" role="alert">{archiveRoot.error.message}</InlineStatus> : null}
      <div style={{ overflow: 'auto', border: '1px solid var(--lk-border)', borderRadius: 'var(--lk-r-md)', background: 'var(--lk-panel)' }}>
      <table style={{ width: '100%', minWidth: 620, borderCollapse: 'collapse', fontSize: 12 }}>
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
                {statusLabels[root.status] ?? root.status}
                {root.integrationError ? ` · ${root.integrationError}` : ''}
              </td>
              <td style={{ ...cell, fontVariantNumeric: 'tabular-nums' }}>{formatCreatedAt(root.createdAt)}</td>
              <td style={cell}>
                {root.name === 'Principal' ? (
                  <span style={{ color: 'var(--lk-fg-4)' }}>Root padrão</span>
                ) : (
                  <Button type="button" variant="ghost" size="sm" disabled={archiveRoot.isPending} onClick={() => archiveRoot.mutate({ id: root.id })}>
                    Arquivar
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <p style={{ color: 'var(--lk-fg-4)', fontSize: 11.5, lineHeight: 1.5, margin: 0 }}>
        Cada Root mantém uma linha de trabalho isolada. Branches, commits, merges e pushes continuam sob controle do Git.
      </p>
    </div>
  );
}
