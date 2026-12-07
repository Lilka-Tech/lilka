import type { CloudJobEnvelope } from '@/server/shared/cloud/cloud-job.contract';

export function runnerTrustScope() {
  const values = (name: string) => [
    ...new Set(
      (process.env[name] ?? '')
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean),
    ),
  ];
  return {
    tenantIds: values('RUNNER_TRUSTED_TENANT_IDS'),
    artifactDigests: values('RUNNER_TRUSTED_ARTIFACT_DIGESTS'),
  };
}
/** The current in-process harness is trusted execution, not a per-tenant sandbox. */
export function assertTrustedRunnerJob(job: Pick<CloudJobEnvelope, 'tenantId' | 'artifactDigest'>): void {
  if (process.env.CLOUD_MULTI_TENANT_EXECUTION_ENABLED === 'true') throw new Error('Trusted harness runtime is not a multi-tenant isolation boundary');
  const scope = runnerTrustScope();
  if (!scope.tenantIds.includes(job.tenantId) || !scope.artifactDigests.includes(job.artifactDigest))
    throw new Error('Run is not allowlisted for trusted harness execution');
}
