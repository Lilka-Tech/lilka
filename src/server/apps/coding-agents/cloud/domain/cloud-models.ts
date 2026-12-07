import { randomUUID } from 'node:crypto';
import type { CloudManifest } from './cloud-manifest';

export type ValidationStatus = 'pending' | 'approved' | 'rejected' | 'quarantined';
export type DeploymentStatus = 'draft' | 'active' | 'inactive' | 'suspended';
export type CloudRunStatus = 'queued' | 'running' | 'cancel_requested' | 'succeeded' | 'failed' | 'cancelled' | 'timed_out';
export type AttemptStatus = 'leased' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'timed_out' | 'stale';

export interface CloudArtifact {
  digest: string;
  publisherId: string;
  manifest: CloudManifest;
  snapshot: Record<string, unknown>;
  status: ValidationStatus;
  validationReport: ValidationReport;
  suspendedAt?: string;
}
export interface ValidationReport {
  errors: string[];
  warnings: string[];
  inventory: string[];
  checkedAt: string;
  sbom?: { format: 'spdx-lite'; packages: Array<{ id: string; kind: string }> };
}
export interface CloudDeploymentRevision {
  id: string;
  deploymentId: string;
  tenantId: string;
  revision: number;
  artifactDigest: string;
  targetKind: 'agent' | 'agency';
  policy: Record<string, unknown>;
  bindings: Record<string, string>;
  createdAt: string;
}
export interface CloudDeployment {
  id: string;
  tenantId: string;
  name: string;
  status: DeploymentStatus;
  activeRevisionId?: string;
  createdAt: string;
  updatedAt: string;
}
export interface CloudRun {
  id: string;
  tenantId: string;
  deploymentId: string;
  deploymentRevisionId: string;
  artifactDigest: string;
  idempotencyKey: string;
  trigger: { type: 'manual' | 'api' | 'webhook'; sourceId?: string };
  inputRef: string;
  status: CloudRunStatus;
  cancelRequestedAt?: string;
  terminalAt?: string;
  outcome?: Record<string, unknown>;
  createdAt: string;
}
export interface RunAttempt {
  id: string;
  runId: string;
  number: number;
  status: AttemptStatus;
  leaseOwner: string;
  leaseExpiresAt: string;
  sandboxId?: string;
  startedAt?: string;
  terminalAt?: string;
  usage?: Record<string, unknown>;
  errorCode?: string;
}
export interface OutboxMessage {
  id: string;
  schemaVersion: 1;
  tenantId: string;
  runId: string;
  priority: number;
  availableAt: string;
  publishedAt?: string;
  attempts: number;
  deadLetteredAt?: string;
}
export interface RunEvent {
  id: string;
  runId: string;
  sequence: number;
  type: string;
  payload: Record<string, unknown>;
  occurredAt: string;
}
export interface RunArtifact {
  id: string;
  runId: string;
  tenantId: string;
  name: string;
  objectKey: string;
  checksum: string;
  size: number;
  mimeType: string;
  status: 'uploading' | 'ready' | 'expired' | 'quarantined';
  expiresAt?: string;
}

export const id = () => randomUUID();
