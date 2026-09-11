import type { CloudJobEnvelope, CloudTerminalState } from '@/server/shared/cloud/cloud-job.contract';

export interface RunnerExecutionResult {
  status: CloudTerminalState;
  outcome: Record<string, unknown>;
  usage: Record<string, number>;
  artifacts?: Array<{ name: string; mimeType: string; bytes: Uint8Array }>;
}

export abstract class RunnerExecutionPort {
  abstract execute(job: CloudJobEnvelope, signal: AbortSignal): Promise<RunnerExecutionResult>;
}
