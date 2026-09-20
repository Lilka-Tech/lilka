import { apiTrpc } from '@/client/lilka/service';

export type WebHarnessPickerProject = {
  id: string;
  name: string;
  visibility: string;
};

/**
 * Keep only Lilka Cloud (shared) projects. The browser has no local
 * filesystem, so purely local projects must never appear or be selectable —
 * WHARN-04 / AD-015. A project is cloud when its visibility is `shared`.
 */
export function selectCloudProjects<T extends { visibility: string }>(projects: readonly T[]): T[] {
  return projects.filter((project) => project.visibility === 'shared');
}

/**
 * Lists the caller's Lilka Cloud projects so a member can pick which harness to
 * manage in the browser (WHARN-01/04). Data comes from the Cloud API router
 * `projectRouter.listMyProjects`; only cloud projects are offered.
 */
export function WebHarnessProjectPicker({ onSelect }: { onSelect: (projectId: string) => void }) {
  const projectsQuery = apiTrpc.projectRouter.listMyProjects.useQuery();

  if (projectsQuery.isLoading) return <div data-web-harness-picker="loading" />;
  if (projectsQuery.isError) return <div data-web-harness-picker="error" role="alert" />;

  const cloudProjects = selectCloudProjects((projectsQuery.data ?? []) as WebHarnessPickerProject[]);

  if (cloudProjects.length === 0) return <div data-web-harness-picker="empty" />;

  return (
    <ul data-web-harness-picker="list">
      {cloudProjects.map((project) => (
        <li key={project.id}>
          <button type="button" data-project-id={project.id} onClick={() => onSelect(project.id)}>
            {project.name}
          </button>
        </li>
      ))}
    </ul>
  );
}
