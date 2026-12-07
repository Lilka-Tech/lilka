import type { CloudManifest } from './cloud-manifest';

export interface CloudSandboxSpec {
  tenantId: string;
  runId: string;
  attemptId: string;
  artifactDigest: string;
  manifest: CloudManifest;
  input: unknown;
  secretBindings: Record<string, string>;
}

export interface CloudExecutionEvent {
  sequence: number;
  type: 'started' | 'stdout' | 'stderr' | 'artifact' | 'completed' | 'cancelled' | 'timed_out';
  occurredAt: string;
  payload: Record<string, unknown>;
}

export interface CloudExecutionResult {
  exitCode: number;
  output?: unknown;
  usage?: { inputTokens?: number; outputTokens?: number; durationMs: number };
  artifacts?: Array<{ name: string; bytes: Uint8Array; mimeType: string }>;
}

export interface CloudExecutionBackend {
  readonly capabilities: { maxDurationMs: number; maxMemoryMiB: number; networkPolicy: boolean; snapshots: boolean };
  create(spec: CloudSandboxSpec): Promise<{ sandboxId: string }>;
  exec(sandboxId: string, signal?: AbortSignal): Promise<CloudExecutionResult>;
  stream(sandboxId: string, afterSequence: number): AsyncIterable<CloudExecutionEvent>;
  cancel(sandboxId: string): Promise<void>;
  destroy(sandboxId: string): Promise<void>;
}

export class FakeCloudExecutionBackend implements CloudExecutionBackend {
  readonly capabilities = { maxDurationMs: 3_600_000, maxMemoryMiB: 4096, networkPolicy: true, snapshots: true };
  private sandboxes = new Map<string, { spec: CloudSandboxSpec; cancelled: boolean; events: CloudExecutionEvent[] }>();

  async create(spec: CloudSandboxSpec): Promise<{ sandboxId: string }> {
    const sandboxId = `fake:${spec.attemptId}`;
    this.sandboxes.set(sandboxId, { spec, cancelled: false, events: [] });
    return { sandboxId };
  }

  async exec(sandboxId: string): Promise<CloudExecutionResult> {
    const sandbox = this.require(sandboxId);
    if (sandbox.cancelled) return { exitCode: 130, usage: { durationMs: 0 } };
    return { exitCode: 0, output: { accepted: true, input: sandbox.spec.input }, usage: { durationMs: 1 } };
  }

  async *stream(sandboxId: string, afterSequence: number): AsyncIterable<CloudExecutionEvent> {
    for (const event of this.require(sandboxId).events.filter((item) => item.sequence > afterSequence)) yield event;
  }

  async cancel(sandboxId: string): Promise<void> {
    this.require(sandboxId).cancelled = true;
  }
  async destroy(sandboxId: string): Promise<void> {
    this.sandboxes.delete(sandboxId);
  }
  private require(id: string) {
    const value = this.sandboxes.get(id);
    if (!value) throw new Error('sandbox not found');
    return value;
  }
}
