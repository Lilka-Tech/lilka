import type { CloudJobEnvelope, CloudTerminalState } from '@/server/shared/cloud/cloud-job.contract';

export interface RunnerExecutionResult {
  status: CloudTerminalState;
  outcome: Record<string, unknown>;
  usage: Record<string, number>;
  artifacts?: Array<{ name: string; mimeType: string; bytes: Uint8Array }>;
}

export type RunnerModelUsageRecorder = (call: number, usage: Record<string, number>) => Promise<void>;

export abstract class RunnerExecutionPort {
  abstract execute(job: CloudJobEnvelope, signal: AbortSignal, recordUsage?: RunnerModelUsageRecorder): Promise<RunnerExecutionResult>;
}
