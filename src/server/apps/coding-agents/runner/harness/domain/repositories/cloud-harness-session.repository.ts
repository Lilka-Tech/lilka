import type { CloudHarnessSessionEntity, CloudHarnessSessionStatus } from '../entities/cloud-harness-session.entity';

export type BootstrapCloudHarnessSessionInput = {
  runId: string;
  taskId: string;
  projectId: string;
  bundleDigest: string;
  workspaceRef: string;
};

export abstract class CloudHarnessSessionRepository {
  abstract bootstrap(input: BootstrapCloudHarnessSessionInput): Promise<CloudHarnessSessionEntity>;
  abstract findByRunId(runId: string): Promise<CloudHarnessSessionEntity | null>;
  abstract updateStatus(sessionId: string, status: CloudHarnessSessionStatus): Promise<void>;
}
