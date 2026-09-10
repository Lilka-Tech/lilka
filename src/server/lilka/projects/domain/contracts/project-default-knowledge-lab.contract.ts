/**
 * Ensures the per-project default Knowledge Lab exists (the ingestion target for the project's own
 * memories, chronicles and conversations). Bound by the knowledge-labs module; optional so isolated
 * tests can construct the create-project use case without the full knowledge graph.
 */
export abstract class ProjectDefaultKnowledgeLabContract {
  abstract ensureForProject(projectId: string): Promise<void>;
}
