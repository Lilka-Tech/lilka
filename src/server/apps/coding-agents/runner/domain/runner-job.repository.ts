import type { CloudJobEnvelope, CloudRunState, CloudTerminalState } from '@/server/shared/cloud/cloud-job.contract';

export interface ClaimedCloudJob {
  attemptId: string;
  job: CloudJobEnvelope;
}

export abstract class RunnerJobRepository {
  abstract claimNext(runnerId: string, leaseMs: number): Promise<ClaimedCloudJob | null>;
  abstract heartbeat(attemptId: string, runnerId: string, leaseMs: number): Promise<boolean>;
  abstract isCancellationRequested(runId: string): Promise<boolean>;
  abstract transition(runId: string, attemptId: string, runnerId: string, next: CloudRunState): Promise<void>;
  abstract complete(
    runId: string,
    attemptId: string,
    runnerId: string,
    status: CloudTerminalState,
    outcome: Record<string, unknown>,
    usage: Record<string, number>,
  ): Promise<void>;
  abstract recordModelUsage(runId: string, attemptId: string, runnerId: string, call: number, usage: Record<string, number>): Promise<void>;
  abstract recoverStale(now?: Date): Promise<number>;
}
