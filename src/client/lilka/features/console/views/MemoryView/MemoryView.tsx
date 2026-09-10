import { useState } from 'react';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { MemoryScopeDetail, MemoryScopeSelector, useMemoryScopeSelection } from '@/client/lilka/features/memories/components/MemoryScopePanel';
import { useProjectMembership } from '@/client/lilka/features/projects/hooks/useProjectMembership';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';

type MemoryCategory = 'user' | 'projects';
const CATEGORIES: ContextNavItem[] = [
  { id: 'user', label: uiText('console.my.memory.c4baca'), icon: 'Lock' },
  { id: 'projects', label: uiText('console.project.memory.8e85df'), icon: 'Projects' },
];

export function MemoryView() {
  const [category, setCategory] = useState<MemoryCategory>('user');
  const projectScope = useMemoryScopeSelection(MemoryScopeType.PROJECT);
  const auth = useAuth();
  const hasConnectedAccount = auth.isAuthenticated && !auth.isMockAuth;
  const syncState = trpc.projectRouter.getProjectSyncState.useQuery(
    projectScope.effectiveScopeId ? { projectId: projectScope.effectiveScopeId } : { projectId: '' },
    { enabled: Boolean(projectScope.effectiveScopeId) },
  );
  const remoteId = syncState.data?.remoteId ?? null;
  const membership = useProjectMembership(remoteId, Boolean(remoteId && auth.isAuthenticated && !auth.isMockAuth));
  const canEditProjectMemory = !remoteId || membership.myRole === 'owner' || membership.myRole === 'admin' || membership.myRole === 'editor';

  return (
    <WorkspaceShell>
      <ContextNav
        items={CATEGORIES}
        activeId={category}
        onSelect={(id) => setCategory(id as MemoryCategory)}
        ariaLabel={uiText('console.memory.scopes.1e9def')}
      />
      {category === 'user' ? (
        <ContentShell
          breadcrumbs={['Console', 'Memory', uiText('console.my.memory.c4baca')]}
          title={uiText('console.my.memory.c4baca')}
          description={uiText('console.your.lilka.account.s.private.profile.and.memories.across.b4a7ab')}
          icon="Lock"
        >
          <InlineStatus compact tone={hasConnectedAccount ? 'success' : 'info'}>
            {hasConnectedAccount
              ? uiText('components.connected.account.private.cache.partitioned.by.account.2defd8')
              : uiText('console.local.profile.private.memory.available.on.this.device.connect.a530a9')}
          </InlineStatus>
          <MemoryScopeDetail scopeType={MemoryScopeType.USER} scopeId={null} ready showExplainer showInjectionPreview />
        </ContentShell>
      ) : (
        <ContentShell
          breadcrumbs={['Console', 'Memory', uiText('console.project.memory.8e85df')]}
          title={uiText('console.project.memory.8e85df')}
          description={uiText('console.context.shared.with.everyone.authorized.in.the.selected.project.35e33d')}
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
