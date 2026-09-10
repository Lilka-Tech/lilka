/**
 * Seeds the mandatory system agencies (Chronicle Curation, Memory Extraction, Self Improvement,
 * Conversation Titles) with paused triggers for a project. Bound by the agencies module; optional
 * so isolated tests can construct the create-project use case without the full agency graph.
 */
export abstract class ProjectSystemSeedContract {
  abstract seedForProject(projectId: string): Promise<void>;
}
