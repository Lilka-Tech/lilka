import type { CloudJobEnvelope } from '@/server/shared/cloud/cloud-job.contract';
import type { RunnerExecutionResult } from './runner-execution.port';

export interface PublishedRunnerArtifact {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  checksum: string;
}
export abstract class RunnerArtifactPublisher {
  abstract publish(job: CloudJobEnvelope, artifacts: NonNullable<RunnerExecutionResult['artifacts']>): Promise<PublishedRunnerArtifact[]>;
}
export class FailClosedRunnerArtifactPublisher extends RunnerArtifactPublisher {
  async publish(_job: CloudJobEnvelope, artifacts: NonNullable<RunnerExecutionResult['artifacts']>): Promise<PublishedRunnerArtifact[]> {
    if (artifacts.length) throw new Error('Runner artifact storage is not configured');
    return [];
  }
}
