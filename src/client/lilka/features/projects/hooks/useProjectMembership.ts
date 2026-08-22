import { apiTrpc } from '@/client/lilka/service';

export function useProjectMembership(remoteProjectId: string | null, enabled = true) {
  const shouldFetch = enabled && Boolean(remoteProjectId);
  const profileQuery = apiTrpc.userRouter.getMyProfile.useQuery(undefined, { enabled: shouldFetch, staleTime: 60_000 });
  const projectsQuery = apiTrpc.projectRouter.listMyProjects.useQuery(undefined, { enabled: shouldFetch, staleTime: 30_000 });
  const membersQuery = apiTrpc.projectRouter.listProjectMembers.useQuery(remoteProjectId!, {
    enabled: shouldFetch,
    staleTime: 30_000,
  });

  const remoteProject = (projectsQuery.data ?? []).find((project) => project.id === remoteProjectId) ?? null;
  const myUserId = profileQuery.data?.id ?? null;
  const isOwner = Boolean(remoteProject && myUserId && remoteProject.ownerId === myUserId);
  const myMembership = (membersQuery.data ?? []).find((member) => member.userId === myUserId) ?? null;
  const isAdmin = isOwner || myMembership?.role === 'admin';

  return {
    isOwner,
    isAdmin,
    myUserId,
    myRole: isOwner ? 'owner' : (myMembership?.role ?? null),
    remoteProject,
    isLoading: shouldFetch && (profileQuery.isLoading || projectsQuery.isLoading),
    isError: profileQuery.isError || projectsQuery.isError,
  };
}
