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

export class FailClosedRunnerExecution extends RunnerExecutionPort {
  async execute(): Promise<RunnerExecutionResult> {
    throw new Error('Runner execution backend is not configured');
  }
}

export class TrustedSmokeRunnerExecution extends RunnerExecutionPort {
  private readonly tenants = parseAllowlist(process.env.RUNNER_TRUSTED_TENANT_IDS);
  private readonly artifacts = parseAllowlist(process.env.RUNNER_TRUSTED_ARTIFACT_DIGESTS);

  async execute(job: CloudJobEnvelope): Promise<RunnerExecutionResult> {
    if (process.env.NODE_ENV === 'PRD' && process.env.CLOUD_MULTI_TENANT_EXECUTION_ENABLED === 'true') {
      throw new Error('Shared-Docker multi-tenant execution is forbidden');
    }
    if (!this.tenants.has(job.tenantId) || !this.artifacts.has(job.artifactDigest)) {
      throw new Error('Run is not allowlisted for trusted beta execution');
    }
    return {
      status: 'succeeded',
      outcome: {
        mode: 'trusted-smoke',
        message: 'Control-plane to runner lifecycle completed; agent execution backend remains disabled',
        correlationId: job.correlationId,
      },
      usage: { durationMs: 0 },
    };
  }
}

function parseAllowlist(value: string | undefined): Set<string> {
  return new Set(
    (value ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  );
}
