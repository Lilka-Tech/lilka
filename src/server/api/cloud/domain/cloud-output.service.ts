import { createHash, randomBytes } from 'node:crypto';
import { id, type RunArtifact, type RunEvent } from './cloud-models';
import { InMemoryCloudStore } from './cloud-store';

const SENSITIVE = /(authorization|password|secret|token|api[-_]?key)/i;
function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, SENSITIVE.test(key) ? '[REDACTED]' : redact(item)]));
}

export class CloudEventStream {
  constructor(
    private store: InMemoryCloudStore,
    private maxEventsPerRun = 10_000,
  ) {}
  append(runId: string, type: string, payload: Record<string, unknown>): RunEvent {
    const events = this.store.events.filter((item) => item.runId === runId);
    if (events.length >= this.maxEventsPerRun) throw new Error('run event limit exceeded');
    const event = {
      id: id(),
      runId,
      sequence: (events.at(-1)?.sequence ?? 0) + 1,
      type,
      payload: redact(payload) as Record<string, unknown>,
      occurredAt: new Date().toISOString(),
    };
    this.store.events.push(event);
    return event;
  }
  replay(runId: string, afterSequence = 0, limit = 100): RunEvent[] {
    return this.store.events.filter((item) => item.runId === runId && item.sequence > afterSequence).slice(0, Math.min(limit, 1000));
  }
}

export class CloudArtifactService {
  constructor(private store: InMemoryCloudStore) {}
  begin(input: Omit<RunArtifact, 'id' | 'status' | 'checksum' | 'objectKey'>): RunArtifact {
    const run = this.store.runs.get(input.runId);
    if (!run || run.tenantId !== input.tenantId) throw new Error('run not found for tenant');
    const artifact = { ...input, id: id(), objectKey: `${input.tenantId}/${input.runId}/${id()}`, checksum: '', status: 'uploading' as const };
    this.store.runArtifacts.set(artifact.id, artifact);
    return artifact;
  }
  complete(artifactId: string, tenantId: string, bytes: Uint8Array): RunArtifact {
    const artifact = this.store.runArtifacts.get(artifactId);
    if (!artifact || artifact.tenantId !== tenantId || artifact.status !== 'uploading') throw new Error('artifact upload not found');
    if (bytes.byteLength !== artifact.size) throw new Error('artifact size mismatch');
    artifact.checksum = `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
    artifact.status = 'ready';
    return artifact;
  }
  signDownload(artifactId: string, tenantId: string, ttlSeconds = 60): string {
    const artifact = this.store.runArtifacts.get(artifactId);
    if (!artifact || artifact.tenantId !== tenantId || artifact.status !== 'ready') throw new Error('artifact not available');
    if (ttlSeconds > 300) throw new Error('download ttl exceeds maximum');
    return `cloud-artifact://${artifact.objectKey}?expires=${Date.now() + ttlSeconds * 1000}&signature=${randomBytes(16).toString('hex')}`;
  }
  expire(now = new Date()): number {
    let count = 0;
    for (const item of this.store.runArtifacts.values())
      if (item.status === 'ready' && item.expiresAt && new Date(item.expiresAt) <= now) {
        item.status = 'expired';
        count++;
      }
    return count;
  }
}
