import { apiTrpc } from '@/client/lilka/service';

export function useProjectMembership(remoteProjectId: string | null, enabled = true) {
  const profileQuery = apiTrpc.userRouter.getMyProfile.useQuery(undefined, { enabled, staleTime: 60_000 });
  const projectsQuery = apiTrpc.projectRouter.listMyProjects.useQuery(undefined, { enabled, staleTime: 30_000 });

  const remoteProject = (projectsQuery.data ?? []).find((project) => project.id === remoteProjectId) ?? null;
  const myUserId = profileQuery.data?.id ?? null;
  const isOwner = Boolean(remoteProject && myUserId && remoteProject.ownerId === myUserId);

  return {
    isOwner,
    myUserId,
    remoteProject,
    isLoading: profileQuery.isLoading || projectsQuery.isLoading,
    isError: profileQuery.isError || projectsQuery.isError,
  };
}
