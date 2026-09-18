import { apiTrpc } from '@/client/lilka/service';

export function useProjectMembership(remoteProjectId: string | null, enabled = true) {
  const shouldFetch = enabled && Boolean(remoteProjectId);
  const profileQuery = apiTrpc.userRouter.getMyProfile.useQuery(undefined, { enabled: shouldFetch, staleTime: 60_000 });
  const projectsQuery = apiTrpc.projectRouter.listMyProjects.useQuery(undefined, { enabled: shouldFetch, staleTime: 30_000 });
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
