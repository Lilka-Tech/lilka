import { useMemo } from 'react';
import { trpc } from '@/client/lilka/service';
import type { ProjectListItemResponse } from '@/server/lilka/projects/inbound/dtos/project.dto';

const PROJECTS_STALE_TIME_MS = 30_000;

/**
 * useProjects — bridge hook around `projectRouter`.
 * Exposes the project list and CRUD / link / conversation mutations
 * with auto-invalidation, so consumers don't have to wire
 * `utils.projectRouter.queryProjects.invalidate()` themselves.
 */
export function useProjects() {
  const utils = trpc.useUtils();
  const list = trpc.projectRouter.queryProjects.useQuery(undefined, { staleTime: PROJECTS_STALE_TIME_MS });

  const invalidate = () => utils.projectRouter.queryProjects.invalidate();

  const create = trpc.projectRouter.createProject.useMutation({
    onSuccess: invalidate,
  });

  const update = trpc.projectRouter.updateProject.useMutation({
    onSuccess: invalidate,
  });

  const remove = trpc.projectRouter.deleteProject.useMutation({
    onSuccess: invalidate,
  });

  const linkAgent = trpc.projectRouter.linkAgent.useMutation({
    onSuccess: invalidate,
  });

  const unlinkAgent = trpc.projectRouter.unlinkAgent.useMutation({
    onSuccess: invalidate,
  });

  const linkAgency = trpc.projectRouter.linkAgency.useMutation({
    onSuccess: invalidate,
  });

  const unlinkAgency = trpc.projectRouter.unlinkAgency.useMutation({
    onSuccess: invalidate,
  });

  const addConversation = trpc.projectRouter.addConversation.useMutation({
    onSuccess: invalidate,
  });

  const removeConversation = trpc.projectRouter.removeConversation.useMutation({
    onSuccess: invalidate,
  });

  const projects = useMemo(() => (list.data ?? []) as unknown as ProjectListItemResponse[], [list.data]);

  return {
    projects,
    isLoading: list.isLoading,
    isError: list.isError,
    error: list.error,
    refetch: list.refetch,
    create,
    update,
    remove,
    linkAgent,
    unlinkAgent,
    linkAgency,
    unlinkAgency,
    addConversation,
    removeConversation,
  };
}

export type UseProjectsReturn = ReturnType<typeof useProjects>;
