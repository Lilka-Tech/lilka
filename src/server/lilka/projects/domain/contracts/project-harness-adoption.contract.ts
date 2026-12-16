export type ProjectHarnessAdoptionResult = {
  adopted: boolean;
  enabled: boolean;
  status?: {
    resourceCounts?: Record<string, number>;
    error?: string | null;
  };
};

/**
 * Adopts and hydrates a discovered project `.agents/` harness during project creation.
 * Bound by HarnessModule; optional so isolated tests can construct CreateProjectUseCase
 * without the full harness graph.
 */
export abstract class ProjectHarnessAdoptionContract {
  abstract ensureSharingFromDisk(projectId: string): Promise<ProjectHarnessAdoptionResult>;
}
