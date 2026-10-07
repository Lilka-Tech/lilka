/**
 * Seeds the default per-project lilkagent when a project is created. Optional so isolated tests can
 * construct the create-project use case without the full agents graph.
 */
export abstract class ProjectSystemSeedContract {
  abstract seedForProject(projectId: string): Promise<void>;
}
