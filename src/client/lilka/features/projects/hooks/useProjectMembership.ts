import { hashKey } from '@tanstack/react-query';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { apiTrpc } from '@/client/lilka/service';

export function useProjectMembership(remoteProjectId: string | null, enabled = true) {
  const auth = useAuth();
  const principal = auth.user && 'sub' in auth.user ? auth.user.sub : (auth.user?.email ?? 'offline');
  const queryKeyHashFn = (key: readonly unknown[]) => hashKey(['project-membership', principal, auth.remoteTenantId ?? 'default', key]);
  const shouldFetch = enabled && Boolean(remoteProjectId);
  const profileQuery = apiTrpc.userRouter.getMyProfile.useQuery(undefined, { enabled: shouldFetch, queryKeyHashFn, gcTime: 0, staleTime: 0 });
  const projectsQuery = apiTrpc.projectRouter.listMyProjects.useQuery(undefined, { enabled: shouldFetch, queryKeyHashFn, gcTime: 0, staleTime: 0 });
  const remoteProject = (projectsQuery.data ?? []).find((project) => project.id === remoteProjectId) ?? null;
  const myUserId = profileQuery.data?.id ?? null;
  const isOwner = Boolean(remoteProject && myUserId && remoteProject.ownerId === myUserId);
  const myRole = isOwner ? 'owner' : (remoteProject?.role ?? null);
  const isAdmin = isOwner || myRole === 'manager';

  return {
    isOwner,
    isAdmin,
    myUserId,
    myRole,
    remoteProject,
    isLoading: shouldFetch && (profileQuery.isLoading || projectsQuery.isLoading),
    isError: profileQuery.isError || projectsQuery.isError,
  };
}
