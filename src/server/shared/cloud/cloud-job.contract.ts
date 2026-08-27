export const CLOUD_JOB_SCHEMA_VERSION = 1 as const;

export type CloudRunState = 'queued' | 'claimed' | 'provisioning' | 'running' | 'cancel_requested' | 'succeeded' | 'failed' | 'cancelled' | 'timed_out';

export type CloudTerminalState = Extract<CloudRunState, 'succeeded' | 'failed' | 'cancelled' | 'timed_out'>;

export interface CloudJobEnvelope {
  schemaVersion: typeof CLOUD_JOB_SCHEMA_VERSION;
  runId: string;
  tenantId: string;
  deploymentRevisionId: string;
  artifactDigest: string;
  inputRef: string;
  workloadSecretTokenRef: string | null;
  limits: {
    deadline: string;
    durationMs: number;
    memoryMiB: number;
    cpuMillis: number;
    allowedHosts: string[];
  };
  priority: number;
  correlationId: string;
}

export const CLOUD_RUN_TRANSITIONS: Readonly<Record<CloudRunState, readonly CloudRunState[]>> = {
  queued: ['claimed', 'cancel_requested', 'failed'],
  claimed: ['provisioning', 'queued', 'cancel_requested', 'failed'],
  provisioning: ['running', 'queued', 'cancel_requested', 'failed', 'timed_out'],
  running: ['cancel_requested', 'succeeded', 'failed', 'timed_out'],
  ['cancel_requested']: ['cancelled', 'failed', 'timed_out'],
  succeeded: [],
  failed: [],
  cancelled: [],
  ['timed_out']: [],
};

export function assertCloudRunTransition(current: CloudRunState, next: CloudRunState): void {
  if (!CLOUD_RUN_TRANSITIONS[current].includes(next)) throw new Error(`Invalid cloud run transition: ${current} -> ${next}`);
}
