import type { CloudHarnessCheckpointEntity } from '../entities/cloud-harness-checkpoint.entity';

export type SaveCloudHarnessCheckpointInput = {
  sessionId: string;
  stepId: string;
  payload: Record<string, unknown>;
};

export abstract class CloudHarnessCheckpointRepository {
  abstract save(input: SaveCloudHarnessCheckpointInput): Promise<CloudHarnessCheckpointEntity>;
  abstract listBySessionId(sessionId: string): Promise<CloudHarnessCheckpointEntity[]>;
}
