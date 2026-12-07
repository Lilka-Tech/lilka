import type { CloudRuntimeSnapshot } from '@/server/apps/coding-agents/cloud/domain/cloud-runtime';
import { CloudLilkaRuntime, type CloudModelAdapter, type CloudToolAdapter } from '@/server/apps/coding-agents/cloud/domain/cloud-runtime';
import type { CloudJobEnvelope } from '@/server/shared/cloud/cloud-job.contract';
import { RunnerExecutionPort, type RunnerExecutionResult } from './runner-execution.port';

export interface PortableExecutionContext {
  snapshot: CloudRuntimeSnapshot;
  input: unknown;
  model: CloudModelAdapter;
  tools: Map<string, CloudToolAdapter>;
  emit: (type: string, payload: Record<string, unknown>) => Promise<void>;
}

export abstract class PortableExecutionContextLoader {
  abstract load(job: CloudJobEnvelope): Promise<PortableExecutionContext>;
}

/** Executes only canonical cloud snapshots. It has no dependency on desktop services or SQLite. */
export class PortableTrustedRunnerExecution extends RunnerExecutionPort {
  private readonly tenants: Set<string>;
  private readonly artifacts: Set<string>;
  constructor(
    private readonly contexts: PortableExecutionContextLoader,
    tenantAllowlist: string[],
    artifactAllowlist: string[],
  ) {
    super();
    this.tenants = new Set(tenantAllowlist);
    this.artifacts = new Set(artifactAllowlist);
  }

  async execute(job: CloudJobEnvelope, signal: AbortSignal): Promise<RunnerExecutionResult> {
    if (process.env.NODE_ENV === 'PRD' && process.env.CLOUD_MULTI_TENANT_EXECUTION_ENABLED === 'true')
      throw new Error('Portable trusted runtime is not an isolation boundary');
    if (!this.tenants.has(job.tenantId) || !this.artifacts.has(job.artifactDigest)) throw new Error('Run is not allowlisted for portable trusted execution');
    if (signal.aborted) throw new Error('Execution aborted');
    const context = await this.contexts.load(job);
    if (signal.aborted) throw new Error('Execution aborted');
    const startedAt = Date.now();
    const result = await new CloudLilkaRuntime(context.model, context.tools).execute(context.snapshot, context.input, signal, context.emit);
    if (signal.aborted) throw new Error('Execution aborted');
    const usage = result.trace.reduce<Record<string, number>>(
      (total, item) => {
        const values = item.usage as Record<string, unknown>;
        for (const [key, value] of Object.entries(values)) if (typeof value === 'number' && Number.isFinite(value)) total[key] = (total[key] ?? 0) + value;
        return total;
      },
      { durationMs: Date.now() - startedAt },
    );
    const bytes = new TextEncoder().encode(JSON.stringify({ output: result.output, trace: result.trace }));
    return { status: 'succeeded', outcome: { output: result.output }, usage, artifacts: [{ name: 'result.json', mimeType: 'application/json', bytes }] };
  }
}
