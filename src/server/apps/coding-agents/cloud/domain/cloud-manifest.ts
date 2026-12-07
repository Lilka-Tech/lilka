import { createHash } from 'node:crypto';
import type { CloudLilkaBundleRef } from '@/server/shared/cloud/cloud-lilka-bundle';

export const CLOUD_MANIFEST_VERSION = 2 as const;

export type CloudTargetKind = 'agent' | 'agency';

export interface CloudManifest {
  schemaVersion: typeof CLOUD_MANIFEST_VERSION;
  runtime: { name: 'lilka'; version: string; entrypoint: string };
  target: { kind: CloudTargetKind; id: string };
  tools?: string[];
  secrets?: string[];
  network?: { allowHosts: string[] };
  filesystem?: { writable: boolean; maxBytes: number };
  limits?: { durationMs: number; memoryMiB: number; cpuMillis: number };
}

export interface CloudSnapshot {
  manifest: CloudManifest;
  target: Record<string, unknown>;
  dependencies: Record<string, Record<string, unknown>>;
  provenance: { publisherId: string; sourceVersion: string; createdAt: string };
  bundle?: CloudLilkaBundleRef;
}

export interface SnapshotArtifact {
  digest: string;
  canonicalJson: string;
  snapshot: CloudSnapshot;
}

const LOCAL_PATH = /(^|[\s"'])(~\/|file:\/\/|\.\.\/|\/[A-Za-z0-9_.-])/;
const SECRET_KEY = /(secret|token|password|api[-_]?key|authorization)/i;

export function validateCloudManifest(value: unknown): CloudManifest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('manifest must be an object');
  const manifest = value as Partial<CloudManifest> & Record<string, unknown>;
  const allowed = new Set(['schemaVersion', 'runtime', 'target', 'tools', 'secrets', 'network', 'filesystem', 'limits']);
  const unknown = Object.keys(manifest).filter((key) => !allowed.has(key));
  if (unknown.length) throw new Error(`unknown manifest capabilities: ${unknown.join(', ')}`);
  if (manifest.schemaVersion !== CLOUD_MANIFEST_VERSION) throw new Error(`unsupported manifest schemaVersion: ${String(manifest.schemaVersion)}`);
  if (!manifest.runtime || manifest.runtime.name !== 'lilka' || !manifest.runtime.version || !manifest.runtime.entrypoint) {
    throw new Error('runtime name, version and entrypoint are required');
  }
  if (LOCAL_PATH.test(manifest.runtime.entrypoint) || manifest.runtime.entrypoint.startsWith('/')) throw new Error('entrypoint must be package-relative');
  if (!manifest.target || !['agent', 'agency'].includes(manifest.target.kind) || !manifest.target.id) throw new Error('valid target is required');
  for (const secret of manifest.secrets ?? []) {
    if (!/^[A-Z][A-Z0-9_]{1,127}$/.test(secret)) throw new Error(`invalid secret binding name: ${secret}`);
  }
  for (const host of manifest.network?.allowHosts ?? []) {
    if (!/^[a-z0-9.-]+$/i.test(host) || host === 'localhost' || host.endsWith('.local')) throw new Error(`invalid network host: ${host}`);
  }
  return {
    schemaVersion: CLOUD_MANIFEST_VERSION,
    runtime: { ...manifest.runtime },
    target: { ...manifest.target },
    tools: [...(manifest.tools ?? [])].sort(),
    secrets: [...(manifest.secrets ?? [])].sort(),
    network: { allowHosts: [...(manifest.network?.allowHosts ?? [])].sort() },
    filesystem: { writable: manifest.filesystem?.writable ?? false, maxBytes: manifest.filesystem?.maxBytes ?? 0 },
    limits: {
      durationMs: manifest.limits?.durationMs ?? 300_000,
      memoryMiB: manifest.limits?.memoryMiB ?? 512,
      cpuMillis: manifest.limits?.cpuMillis ?? 1_000,
    },
  };
}

export function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalize(item)}`).join(',')}}`;
}

function assertSnapshotSafe(value: unknown, path = 'snapshot'): void {
  if (typeof value === 'string' && LOCAL_PATH.test(value)) throw new Error(`${path} contains a local path`);
  if (!value || typeof value !== 'object') return;
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (SECRET_KEY.test(key)) throw new Error(`${path}.${key} may contain secret material`);
    assertSnapshotSafe(item, `${path}.${key}`);
  }
}

function assertBundleRef(value: unknown): CloudLilkaBundleRef | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('snapshot.bundle must be an object');
  const bundle = value as Partial<CloudLilkaBundleRef>;
  if (bundle.format !== 'lilka-harness-v1' || bundle.encoding !== 'tar+gzip') throw new Error('snapshot.bundle uses an unsupported format');
  if (!bundle.objectKey || !bundle.checksum || typeof bundle.size !== 'number' || bundle.size < 1) throw new Error('snapshot.bundle reference is incomplete');
  if (!/^sha256:[a-f0-9]{64}$/.test(bundle.checksum)) throw new Error('snapshot.bundle checksum must be sha256');
  if (LOCAL_PATH.test(bundle.objectKey)) throw new Error('snapshot.bundle objectKey contains a local path');
  return {
    format: 'lilka-harness-v1',
    encoding: 'tar+gzip',
    objectKey: bundle.objectKey,
    checksum: bundle.checksum,
    size: bundle.size,
  };
}

export function assembleCloudSnapshot(input: Omit<CloudSnapshot, 'manifest'> & { manifest: unknown; bundle?: unknown }): SnapshotArtifact {
  const manifest = validateCloudManifest(input.manifest);
  const bundle = assertBundleRef(input.bundle);
  const snapshot: CloudSnapshot = { ...input, manifest, bundle };
  assertSnapshotSafe(snapshot.target);
  assertSnapshotSafe(snapshot.dependencies);
  if (bundle) assertSnapshotSafe(bundle);
  const dependencyIds = new Set(Object.keys(snapshot.dependencies));
  const required = [manifest.target.id, ...(manifest.tools ?? [])];
  const missing = required.filter((id) => id !== manifest.target.id && !dependencyIds.has(id));
  if (missing.length) throw new Error(`missing snapshot dependencies: ${missing.join(', ')}`);
  const canonicalJson = canonicalize(snapshot);
  return { snapshot, canonicalJson, digest: `sha256:${createHash('sha256').update(canonicalJson).digest('hex')}` };
}

export function createCloudSnapshot(input: Omit<CloudSnapshot, 'manifest'> & { manifest: unknown; bundle?: unknown }): SnapshotArtifact {
  const artifact = assembleCloudSnapshot(input);
  if (artifact.snapshot.manifest.target.kind === 'agency' && !artifact.snapshot.bundle) {
    throw new Error('agency cloud artifacts require a harness bundle');
  }
  return artifact;
}
