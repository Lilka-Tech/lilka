import type { CloudArtifact, CloudDeployment, CloudDeploymentRevision, CloudRun, OutboxMessage, RunArtifact, RunAttempt, RunEvent } from './cloud-models';

export class InMemoryCloudStore {
  artifacts = new Map<string, CloudArtifact>();
  deployments = new Map<string, CloudDeployment>();
  revisions = new Map<string, CloudDeploymentRevision>();
  runs = new Map<string, CloudRun>();
  attempts = new Map<string, RunAttempt>();
  outbox = new Map<string, OutboxMessage>();
  events: RunEvent[] = [];
  runArtifacts = new Map<string, RunArtifact>();
  private locks = new Set<string>();

  atomic<T>(key: string, action: () => T): T {
    if (this.locks.has(key)) throw new Error(`concurrent mutation rejected: ${key}`);
    this.locks.add(key);
    try {
      return action();
    } finally {
      this.locks.delete(key);
    }
  }
}
