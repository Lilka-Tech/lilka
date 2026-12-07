import type { CloudExecutionBackend } from './cloud-execution.contract';
import { type CloudArtifact, type CloudDeployment, type CloudDeploymentRevision, id } from './cloud-models';
import { InMemoryCloudStore } from './cloud-store';

export interface PreflightContext {
  availableTools: Set<string>;
  boundSecrets: Set<string>;
  allowedHosts: Set<string>;
  maxDurationMs: number;
  maxMemoryMiB: number;
}

export class CloudDeploymentService {
  constructor(
    private readonly store: InMemoryCloudStore,
    private readonly backend: CloudExecutionBackend,
  ) {}

  publish(artifact: CloudArtifact): CloudArtifact {
    const existing = this.store.artifacts.get(artifact.digest);
    if (existing) return existing;
    if (artifact.status !== 'approved') throw new Error('only approved artifacts can be published');
    this.store.artifacts.set(artifact.digest, structuredClone(artifact));
    return artifact;
  }

  create(tenantId: string, name: string): CloudDeployment {
    const now = new Date().toISOString();
    const deployment = { id: id(), tenantId, name, status: 'draft' as const, createdAt: now, updatedAt: now };
    this.store.deployments.set(deployment.id, deployment);
    return deployment;
  }

  revise(
    deploymentId: string,
    tenantId: string,
    artifactDigest: string,
    policy: Record<string, unknown>,
    bindings: Record<string, string>,
  ): CloudDeploymentRevision {
    this.requireDeployment(deploymentId, tenantId);
    const artifact = this.requireArtifact(artifactDigest);
    const revisionNumber = [...this.store.revisions.values()].filter((item) => item.deploymentId === deploymentId).length + 1;
    const revision = {
      id: id(),
      deploymentId,
      tenantId,
      revision: revisionNumber,
      artifactDigest,
      targetKind: artifact.manifest.target.kind,
      policy: structuredClone(policy),
      bindings: structuredClone(bindings),
      createdAt: new Date().toISOString(),
    };
    this.store.revisions.set(revision.id, revision);
    return revision;
  }

  preflight(revisionId: string, tenantId: string, context: PreflightContext): { ok: boolean; errors: string[] } {
    const revision = this.requireRevision(revisionId, tenantId);
    const artifact = this.requireArtifact(revision.artifactDigest);
    const errors: string[] = [];
    if (artifact.status !== 'approved' || artifact.suspendedAt) errors.push('artifact is not approved for execution');
    for (const tool of artifact.manifest.tools ?? []) if (!context.availableTools.has(tool)) errors.push(`tool is unavailable: ${tool}`);
    for (const secret of artifact.manifest.secrets ?? [])
      if (!context.boundSecrets.has(secret) || !revision.bindings[secret]) errors.push(`secret binding is missing: ${secret}`);
    for (const host of artifact.manifest.network?.allowHosts ?? []) if (!context.allowedHosts.has(host)) errors.push(`network host is not allowed: ${host}`);
    const limits = artifact.manifest.limits ?? { durationMs: 300_000, memoryMiB: 512, cpuMillis: 1_000 };
    if (limits.durationMs > Math.min(context.maxDurationMs, this.backend.capabilities.maxDurationMs)) errors.push('duration exceeds backend or plan limit');
    if (limits.memoryMiB > Math.min(context.maxMemoryMiB, this.backend.capabilities.maxMemoryMiB)) errors.push('memory exceeds backend or plan limit');
    return { ok: errors.length === 0, errors };
  }

  activate(deploymentId: string, revisionId: string, tenantId: string, context: PreflightContext): CloudDeployment {
    const deployment = this.requireDeployment(deploymentId, tenantId);
    const revision = this.requireRevision(revisionId, tenantId);
    if (revision.deploymentId !== deploymentId) throw new Error('revision does not belong to deployment');
    const result = this.preflight(revisionId, tenantId, context);
    if (!result.ok) throw new Error(`preflight failed: ${result.errors.join('; ')}`);
    deployment.activeRevisionId = revisionId;
    deployment.status = 'active';
    deployment.updatedAt = new Date().toISOString();
    return deployment;
  }

  rollback(deploymentId: string, tenantId: string, targetRevisionId: string, context: PreflightContext) {
    return this.activate(deploymentId, targetRevisionId, tenantId, context);
  }

  suspendArtifact(digest: string): void {
    const artifact = this.requireArtifact(digest);
    artifact.suspendedAt = new Date().toISOString();
    for (const deployment of this.store.deployments.values()) {
      const revision = deployment.activeRevisionId ? this.store.revisions.get(deployment.activeRevisionId) : undefined;
      if (revision?.artifactDigest === digest) deployment.status = 'suspended';
    }
  }

  requireActive(deploymentId: string, tenantId: string) {
    const deployment = this.requireDeployment(deploymentId, tenantId);
    if (deployment.status !== 'active' || !deployment.activeRevisionId) throw new Error('deployment is not active');
    const revision = this.requireRevision(deployment.activeRevisionId, tenantId);
    const artifact = this.requireArtifact(revision.artifactDigest);
    if (artifact.suspendedAt) throw new Error('artifact is suspended');
    return { deployment, revision, artifact };
  }

  private requireDeployment(id: string, tenantId: string) {
    const item = this.store.deployments.get(id);
    if (!item || item.tenantId !== tenantId) throw new Error('deployment not found');
    return item;
  }
  private requireRevision(id: string, tenantId: string) {
    const item = this.store.revisions.get(id);
    if (!item || item.tenantId !== tenantId) throw new Error('revision not found');
    return item;
  }
  private requireArtifact(digest: string) {
    const item = this.store.artifacts.get(digest);
    if (!item) throw new Error('artifact not found');
    return item;
  }
}
