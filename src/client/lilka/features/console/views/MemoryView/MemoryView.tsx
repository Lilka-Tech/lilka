import { useState } from 'react';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { MemoryScopeDetail, MemoryScopeSelector, useMemoryScopeSelection } from '@/client/lilka/features/memories/components/MemoryScopePanel';
import { useProjectMembership } from '@/client/lilka/features/projects/hooks/useProjectMembership';
import { trpc } from '@/client/lilka/service';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';

type MemoryCategory = 'user' | 'projects';
const CATEGORIES: ContextNavItem[] = [
  { id: 'user', label: 'Minha memória', icon: 'Lock' },
  { id: 'projects', label: 'Memória dos projetos', icon: 'Projects' },
];

export function MemoryView() {
  const [category, setCategory] = useState<MemoryCategory>('user');
  const projectScope = useMemoryScopeSelection(MemoryScopeType.PROJECT);
  const auth = useAuth();
  const syncState = trpc.projectRouter.getProjectSyncState.useQuery(
    projectScope.effectiveScopeId ? { projectId: projectScope.effectiveScopeId } : { projectId: '' },
    { enabled: Boolean(projectScope.effectiveScopeId) },
  );
  const remoteId = syncState.data?.remoteId ?? null;
  const membership = useProjectMembership(remoteId, Boolean(remoteId && auth.isAuthenticated && !auth.isMockAuth));
  const canEditProjectMemory = !remoteId || membership.myRole === 'owner' || membership.myRole === 'admin' || membership.myRole === 'editor';

  return (
    <WorkspaceShell>
      <ContextNav items={CATEGORIES} activeId={category} onSelect={(id) => setCategory(id as MemoryCategory)} ariaLabel="Escopos de memória" />
      {category === 'user' ? (
        <ContentShell
          breadcrumbs={['Console', 'Memory', 'Minha memória']}
          title="Minha memória"
          description="Perfil e lembranças privadas da sua conta Lilka, combinadas entre todos os seus projetos."
          icon="Lock"
        >
          <InlineStatus compact tone={auth.isAuthenticated && !auth.isMockAuth ? 'success' : 'warning'}>
            {auth.isAuthenticated && !auth.isMockAuth
              ? 'Conta conectada · cache privado particionado por conta'
              : 'Entre com uma conta Lilka para ler, sincronizar e injetar memória privada.'}
          </InlineStatus>
          <MemoryScopeDetail
            scopeType={MemoryScopeType.USER}
            scopeId={null}
            ready={auth.isAuthenticated && !auth.isMockAuth}
            showExplainer
            showInjectionPreview
          />
        </ContentShell>
      ) : (
        <ContentShell
          breadcrumbs={['Console', 'Memory', 'Memória dos projetos']}
          title="Memória dos projetos"
          description="Contexto compartilhado com todas as pessoas autorizadas no projeto selecionado."
          icon="Projects"
        >
          <MemoryScopeSelector scope={projectScope} />
          <MemoryScopeDetail
            scopeType={MemoryScopeType.PROJECT}
            scopeId={projectScope.effectiveScopeId}
            ready={projectScope.ready}
            showExplainer
            showInjectionPreview
            editable={canEditProjectMemory}
          />
        </ContentShell>
      )}
    </WorkspaceShell>
  );
}
