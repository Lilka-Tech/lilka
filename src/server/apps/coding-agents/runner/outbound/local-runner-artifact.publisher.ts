import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { LocalCloudArtifactStore } from '@/server/apps/coding-agents/cloud/outbound/local-cloud-artifact.store';
import type { CloudJobEnvelope } from '@/server/shared/cloud/cloud-job.contract';
import { type PublishedRunnerArtifact, RunnerArtifactPublisher } from '../domain/runner-artifact.publisher';
import type { RunnerExecutionResult } from '../domain/runner-execution.port';

export class LocalRunnerArtifactPublisher extends RunnerArtifactPublisher {
  constructor(
    private readonly database: DataSource,
    private readonly store: LocalCloudArtifactStore,
  ) {
    super();
  }
  async publish(job: CloudJobEnvelope, artifacts: NonNullable<RunnerExecutionResult['artifacts']>): Promise<PublishedRunnerArtifact[]> {
    const published: PublishedRunnerArtifact[] = [];
    for (const artifact of artifacts) {
      if (!artifact.name || artifact.name.length > 200 || artifact.bytes.byteLength > 25 * 1024 * 1024) throw new Error('Invalid runner artifact');
      const stored = await this.store.put(job.tenantId, job.runId, artifact.bytes);
      const id = randomUUID();
      try {
        await this.database.query(
          `INSERT INTO cloud_run_artifact (id, "runId", "tenantId", name, "objectKey", checksum, size, "mimeType", status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ready')`,
          [id, job.runId, job.tenantId, artifact.name, stored.objectKey, stored.checksum, stored.size, artifact.mimeType],
        );
      } catch (error) {
        await this.store.delete(stored.objectKey, job.tenantId);
        throw error;
      }
      published.push({ id, name: artifact.name, mimeType: artifact.mimeType, size: stored.size, checksum: stored.checksum });
    }
    return published;
  }
}
