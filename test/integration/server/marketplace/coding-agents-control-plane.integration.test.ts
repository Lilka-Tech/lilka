import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createTRPCClient, httpLink } from '@trpc/client';
import { DataSource } from 'typeorm';
import { ApiAccessTokenService } from '@/server/api/auth/domain/services/api-access-token.service';
import { BillingModule } from '@/server/api/billing/billing.module';
import { BillingRepository } from '@/server/api/billing/domain/repositories/billing.repository';
import { ProjectRepository } from '@/server/api/projects/domain/repositories/project.repository';
import { ProjectsModule } from '@/server/api/projects/projects.module';
import { TenantMemberEntity } from '@/server/api/tenancy/domain/entities/tenant-member.entity';
import { TenantRepository } from '@/server/api/tenancy/domain/repositories/tenant.repository';
import { TenancyModule } from '@/server/api/tenancy/tenancy.module';
import { UserEntity } from '@/server/api/users/domain/entities/user.entity';
import { UsersModule } from '@/server/api/users/users.module';
import { CloudModule } from '@/server/apps/coding-agents/cloud/cloud.module';
import type { CloudManifest } from '@/server/apps/coding-agents/cloud/domain/cloud-manifest';
import { CloudEventStream } from '@/server/apps/coding-agents/cloud/domain/cloud-output.service';
import { CloudRunQueuePort, type QueuedCloudRun } from '@/server/apps/coding-agents/cloud/domain/cloud-ports';
import { InMemoryCloudStore } from '@/server/apps/coding-agents/cloud/domain/cloud-store';
import { CloudDeploymentEntity, CloudRunEntity, CloudRunOutboxEntity } from '@/server/apps/coding-agents/cloud/domain/entities/cloud-execution.entity';
import { CallbackService } from '@/server/apps/coding-agents/cloud/domain/services/callback.service';
import { EgressPolicyService } from '@/server/apps/coding-agents/cloud/domain/services/egress-policy.service';
import { WebhookSecurityService } from '@/server/apps/coding-agents/cloud/domain/services/webhook-security.service';
import { LocalCloudArtifactStore } from '@/server/apps/coding-agents/cloud/outbound/local-cloud-artifact.store';
import { CloudTasksModule } from '@/server/apps/coding-agents/cloud-tasks/cloud-tasks.module';
import { CloudTaskService } from '@/server/apps/coding-agents/cloud-tasks/domain/services/cloud-task.service';
import { CodingAgentsHealthController } from '@/server/apps/coding-agents/coding-agents-health.controller';
import { PortableExecutionContextLoader, PortableTrustedRunnerExecution } from '@/server/apps/coding-agents/runner/domain/portable-runner-execution';
import { type PublishedRunnerArtifact, RunnerArtifactPublisher } from '@/server/apps/coding-agents/runner/domain/runner-artifact.publisher';
import { type ClaimedRunnerJob, RunnerJobRepository } from '@/server/apps/coding-agents/runner/domain/runner-job.repository';
import { RunnerLoopService } from '@/server/apps/coding-agents/runner/domain/runner-loop.service';
import { assertTrustedRunnerJob } from '@/server/apps/coding-agents/runner/domain/runner-trust-policy';
import { RunnerHealthController } from '@/server/apps/coding-agents/runner/inbound/runner-health.controller';
import type { CloudJobEnvelope, CloudRunState } from '@/server/shared/cloud/cloud-job.contract';
import { packHarnessDirectory } from '@/server/shared/cloud/cloud-lilka-bundle';
import { DatabaseReadinessService } from '@/server/shared/modules/runtime/database-readiness.service';
import { PortableAgencyCodec, PortableAgentCodec } from '@/server/shared/portable/portable-resource.codecs';
import { createMarketplaceHttpTestApp, type MarketplaceHttpTestApp } from './setup';

const JWT_SECRET = 'coding-agents-control-plane-jwt-secret-32-chars';

class RecordingCloudRunQueue extends CloudRunQueuePort {
  readonly enqueued: QueuedCloudRun[] = [];
  async enqueue(job: QueuedCloudRun): Promise<void> {
    this.enqueued.push(job);
  }
}

async function createPortableAgencyBundle(agencyId: string, agentId: string): Promise<Buffer> {
  const dir = await mkdtemp(path.join(tmpdir(), 'lilka-ca-bundle-'));
  try {
    await writeFile(path.join(dir, 'config.yaml'), 'schema: 1\n', 'utf8');
    await mkdir(path.join(dir, 'agents', agentId), { recursive: true });
    await writeFile(
      path.join(dir, 'agents', agentId, 'agent.md'),
      PortableAgentCodec.serialize({
        metadata: { id: agentId, name: 'Coder Agent', description: 'Writes clean code', enabled: true },
        systemPrompt: 'You are a deterministic coding agent.',
        config: {
          backendRequirements: [],
          modelRequirements: ['openai:gpt-4o-mini'],
          toolRefs: [],
          toolUseMode: 'progressive',
          toolExecutionMode: 'sync',
          skillRefs: [],
          skillUseMode: 'progressive',
          mcpRefs: [],
          mcpUseMode: 'progressive',
          executionSequence: [],
          generation: {},
        } as any,
      }),
      'utf8',
    );
    await mkdir(path.join(dir, 'agencies', agencyId), { recursive: true });
    await writeFile(
      path.join(dir, 'agencies', agencyId, 'agency.md'),
      PortableAgencyCodec.serialize({
        metadata: { id: agencyId, name: 'Code Pipeline', description: 'Vertical coding agency', version: 1 },
        config: {
          entryStepId: 'implement',
          output: { format: 'md', path: null },
          steps: [
            {
              id: 'implement',
              name: 'Implement',
              description: 'Implement the requested change',
              kind: 'normal',
              agentRef: `agent:${agentId}`,
              subAgencyRef: null,
              parentId: null,
              allowedNextStepIds: ['verify'],
              maxRetries: 1,
            },
            {
              id: 'verify',
              name: 'Verify',
              description: 'Verify output quality',
              kind: 'final',
              agentRef: `agent:${agentId}`,
              subAgencyRef: null,
              parentId: null,
              allowedNextStepIds: [],
              maxRetries: 1,
            },
          ],
        } as any,
      }),
      'utf8',
    );
    return await packHarnessDirectory(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function createTrpcClient(baseUrl: string, headers: Record<string, string>) {
  return createTRPCClient<any>({
    links: [
      httpLink({
        url: `${baseUrl}/trpc`,
        headers: () => headers,
      }),
    ],
  });
}

describe('Coding Agents vertical control plane, webhooks & runner integration (SQLite)', () => {
  let server: MarketplaceHttpTestApp;
  let dataSource: DataSource;
  let artifactRoot: string;
  const runQueue = new RecordingCloudRunQueue();

  const savedEnv = {
    CLOUD_ARTIFACT_PATH: process.env.CLOUD_ARTIFACT_PATH,
    CLOUD_VAULT_PATH: process.env.CLOUD_VAULT_PATH,
    CLOUD_VAULT_MASTER_KEY: process.env.CLOUD_VAULT_MASTER_KEY,
    CLOUD_TENANT_ARTIFACT_PARTITIONS: process.env.CLOUD_TENANT_ARTIFACT_PARTITIONS,
  };

  let ownerToken = '';
  let viewerToken = '';
  let outsiderToken = '';
  let foreignToken = '';

  let ownerUserId = '';
  let viewerUserId = '';
  let outsiderUserId = '';
  let tenantAId = '';
  let tenantBId = '';
  let projectAId = '';
  let agencyRevisionId = '';
  let agencyDeploymentId = '';
  const agencyId = randomUUID();
  const agentId = 'coder';

  beforeAll(async () => {
    artifactRoot = await mkdtemp(path.join(tmpdir(), 'lilka-ca-artifacts-'));
    process.env.CLOUD_ARTIFACT_PATH = artifactRoot;
    process.env.CLOUD_VAULT_PATH = path.join(artifactRoot, 'vault');
    process.env.CLOUD_VAULT_MASTER_KEY = randomBytes(32).toString('base64');
    delete process.env.CLOUD_TENANT_ARTIFACT_PARTITIONS;

    server = await createMarketplaceHttpTestApp([UsersModule, TenancyModule, ProjectsModule, BillingModule, CloudTasksModule, CloudModule], {
      jwtSecret: JWT_SECRET,
      apiDevAuth: false,
      controllers: [CodingAgentsHealthController],
      providers: [DatabaseReadinessService],
      overrides: [{ provide: CloudRunQueuePort, useValue: runQueue }],
    });
    dataSource = server.moduleRef.get(DataSource);

    const users = dataSource.getRepository(UserEntity);
    const owner = await users.save(
      users.create({ externalIdentity: 'ca|owner', displayName: 'Owner A', email: 'owner-a@ca.invalid', avatarUrl: null, bio: null }),
    );
    const viewer = await users.save(
      users.create({ externalIdentity: 'ca|viewer', displayName: 'Viewer A', email: 'viewer-a@ca.invalid', avatarUrl: null, bio: null }),
    );
    const outsider = await users.save(
      users.create({ externalIdentity: 'ca|outsider', displayName: 'Outsider A', email: 'outsider-a@ca.invalid', avatarUrl: null, bio: null }),
    );
    const foreign = await users.save(
      users.create({ externalIdentity: 'ca|foreign', displayName: 'Foreign B', email: 'foreign-b@ca.invalid', avatarUrl: null, bio: null }),
    );

    ownerUserId = owner.id;
    viewerUserId = viewer.id;
    outsiderUserId = outsider.id;

    const tenants = server.moduleRef.get(TenantRepository);
    const tenantA = await tenants.createOrganization(owner.id, 'Coding Agents Org A');
    const tenantB = await tenants.ensurePersonal(foreign.id, foreign.displayName);
    tenantAId = tenantA.id;
    tenantBId = tenantB.id;

    // Add viewer & outsider to tenant A as tenant members
    await dataSource.getRepository(TenantMemberEntity).save([
      { tenantId: tenantAId, userId: viewerUserId, role: 'member' },
      { tenantId: tenantAId, userId: outsiderUserId, role: 'member' },
    ]);

    // Grant active `team` subscription to tenantA (cloud_runs, webhooks, app:coding-agents)
    await server.moduleRef.get(BillingRepository).upsertProviderSubscription({
      tenantId: tenantAId,
      providerSubscriptionId: 'sub_ca_team_a',
      planCode: 'team',
      status: 'active',
      providerCreatedAt: new Date(),
    });

    // Create project in tenant A with owner as manager and viewer as non_manager (outsider is NOT a project member)
    const projectRepo = server.moduleRef.get(ProjectRepository);
    const project = await projectRepo.createWithOwnerMember(
      { tenantId: tenantAId, name: 'Coding Agents Repo', visibility: 'shared', ownerId: ownerUserId, snapshot: {}, version: 1 },
      ownerUserId,
    );
    await projectRepo.addMember({ projectId: project.id, userId: viewerUserId, role: 'non_manager' });
    projectAId = project.id;

    const tokens = server.moduleRef.get(ApiAccessTokenService);
    ownerToken = await tokens.signAccessToken({ sub: owner.externalIdentity, name: owner.displayName, email: owner.email });
    viewerToken = await tokens.signAccessToken({ sub: viewer.externalIdentity, name: viewer.displayName, email: viewer.email });
    outsiderToken = await tokens.signAccessToken({ sub: outsider.externalIdentity, name: outsider.displayName, email: outsider.email });
    foreignToken = await tokens.signAccessToken({ sub: foreign.externalIdentity, name: foreign.displayName, email: foreign.email });
  });

  afterAll(async () => {
    await server?.close();
    if (artifactRoot) await rm(artifactRoot, { recursive: true, force: true });
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('serves /health and /ready for coding-agents app', async () => {
    const health = await fetch(`${server.baseUrl}/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ status: 'ok', service: 'lilka-coding-agents' });

    const ready = await fetch(`${server.baseUrl}/ready`);
    expect(ready.status).toBe(200);
    expect(await ready.json()).toEqual({ status: 'ready', service: 'lilka-coding-agents' });
  });

  it('validates, publishes, reviews, and tenant-isolates agent and bundled agency artifacts', async () => {
    const ownerHeaders = { Authorization: `Bearer ${ownerToken}`, 'X-Lilka-Tenant-Id': tenantAId, 'content-type': 'application/json' };
    const foreignHeaders = { Authorization: `Bearer ${foreignToken}`, 'X-Lilka-Tenant-Id': tenantBId };

    // Agency artifact without bundle is rejected (400)
    const agencyManifest: CloudManifest = {
      schemaVersion: 2,
      runtime: { name: 'lilka', version: '1.0.0', entrypoint: 'index.ts' },
      target: { kind: 'agency', id: agencyId },
      network: { allowHosts: ['api.github.com'] },
    };
    const agencySource = {
      kind: 'agency' as const,
      value: {
        id: agencyId,
        name: 'Code Pipeline',
        description: 'Vertical coding agency',
        entryStepId: 'implement',
        steps: [
          {
            id: 'implement',
            name: 'Implement',
            prompt: 'Implement change',
            agent: { id: agentId, name: 'Coder', description: 'Codes', systemPrompt: 'Write code cleanly' },
            allowedNextStepIds: ['verify'],
          },
          {
            id: 'verify',
            name: 'Verify',
            prompt: 'Verify output',
            agent: { id: agentId, name: 'Coder', description: 'Codes', systemPrompt: 'Write code cleanly' },
            allowedNextStepIds: [],
            stepKind: 'final' as const,
          },
        ],
      },
    };

    const missingBundleRes = await fetch(`${server.baseUrl}/v1/cloud/artifacts`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ manifest: agencyManifest, source: agencySource, sourceVersion: '1.0.0' }),
    });
    expect(missingBundleRes.status).toBe(400);

    // Agent artifact containing lifecycle script ("postinstall") is rejected by package validator
    const badAgentRes = await fetch(`${server.baseUrl}/v1/cloud/artifacts`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({
        manifest: {
          schemaVersion: 2,
          runtime: { name: 'lilka', version: '1.0.0', entrypoint: 'agent.ts' },
          target: { kind: 'agent', id: 'bad-agent' },
        },
        source: {
          kind: 'agent',
          value: { id: 'bad-agent', name: 'Bad', description: 'Runs postinstall hook', systemPrompt: 'Bad prompt' },
        },
        sourceVersion: '0.1.0',
      }),
    });
    expect(badAgentRes.status).toBe(201);
    const badAgent = (await badAgentRes.json()) as { status: string; validationReport: { errors: string[]; sbom: { format: string } } };
    expect(badAgent.status).toBe('rejected');
    expect(badAgent.validationReport.errors.some((err) => err.includes('lifecycle scripts'))).toBe(true);
    expect(badAgent.validationReport.sbom.format).toBe('spdx-lite');

    // Valid bundled agency artifact is published and approved
    const bundleBytes = await createPortableAgencyBundle(agencyId, agentId);
    const publishRes = await fetch(`${server.baseUrl}/v1/cloud/artifacts`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({
        manifest: agencyManifest,
        source: agencySource,
        sourceVersion: '1.0.0',
        bundle: { encoding: 'base64', bytes: bundleBytes.toString('base64') },
      }),
    });
    expect(publishRes.status).toBe(201);
    const artifact = (await publishRes.json()) as { digest: string; status: string; snapshot: { bundle?: { checksum: string } } };
    expect(artifact.status).toBe('approved');
    expect(artifact.snapshot.bundle?.checksum).toMatch(/^sha256:[a-f0-9]{64}$/);

    // Owner can retrieve & review; foreign tenant gets 404
    const getOwn = await fetch(`${server.baseUrl}/v1/cloud/artifacts/${encodeURIComponent(artifact.digest)}`, {
      headers: { Authorization: ownerHeaders.Authorization, 'X-Lilka-Tenant-Id': tenantAId },
    });
    expect(getOwn.status).toBe(200);
    const getForeign = await fetch(`${server.baseUrl}/v1/cloud/artifacts/${encodeURIComponent(artifact.digest)}`, {
      headers: foreignHeaders,
    });
    expect(getForeign.status).toBe(404);

    // Quarantine -> re-approve review workflow
    const quarantine = await fetch(`${server.baseUrl}/v1/cloud/artifacts/${encodeURIComponent(artifact.digest)}/review`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ status: 'quarantined', reason: 'Routine audit hold' }),
    });
    expect(quarantine.status).toBe(201);
    expect(((await quarantine.json()) as { status: string }).status).toBe('quarantined');

    const approve = await fetch(`${server.baseUrl}/v1/cloud/artifacts/${encodeURIComponent(artifact.digest)}/review`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ status: 'approved', reason: 'Audit cleared' }),
    });
    expect(approve.status).toBe(201);
    expect(((await approve.json()) as { status: string }).status).toBe('approved');

    // Create deployment and revision pointing to the approved agency artifact
    const depRes = await fetch(`${server.baseUrl}/v1/cloud/deployments`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ name: 'Production Code Pipeline' }),
    });
    expect(depRes.status).toBe(201);
    const deployment = (await depRes.json()) as { id: string };
    agencyDeploymentId = deployment.id;

    const revRes = await fetch(`${server.baseUrl}/v1/cloud/deployments/${deployment.id}/revisions`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ artifactDigest: artifact.digest, policy: { maxTurns: 10 }, bindings: {} }),
    });
    expect(revRes.status).toBe(201);
    const revision = (await revRes.json()) as { id: string; revision: number; targetKind: string };
    expect(revision.revision).toBe(1);
    expect(revision.targetKind).toBe('agency');
    agencyRevisionId = revision.id;

    // Activate revision in SQLite store (HTTP POST /activate uses PG FOR UPDATE and is covered in apps/coding-agents-vertical)
    await dataSource.getRepository(CloudDeploymentEntity).update(deployment.id, { activeRevisionId: revision.id, status: 'active' });

    const listDepsForeign = await fetch(`${server.baseUrl}/v1/cloud/deployments`, { headers: foreignHeaders });
    expect(listDepsForeign.status).toBe(200);
    expect(await listDepsForeign.json()).toEqual([]);
  });

  it('manages cloud runs, task mirrors, comments, retries, and role/tenant isolation over HTTP and tRPC', async () => {
    const ownerJson = { Authorization: `Bearer ${ownerToken}`, 'X-Lilka-Tenant-Id': tenantAId, 'content-type': 'application/json' };
    const ownerAuth = { Authorization: `Bearer ${ownerToken}`, 'X-Lilka-Tenant-Id': tenantAId };
    const viewerJson = { Authorization: `Bearer ${viewerToken}`, 'X-Lilka-Tenant-Id': tenantAId, 'content-type': 'application/json' };
    const viewerAuth = { Authorization: `Bearer ${viewerToken}`, 'X-Lilka-Tenant-Id': tenantAId };
    const outsiderAuth = { Authorization: `Bearer ${outsiderToken}`, 'X-Lilka-Tenant-Id': tenantAId };
    const foreignAuth = { Authorization: `Bearer ${foreignToken}`, 'X-Lilka-Tenant-Id': tenantBId };

    // Viewer (non_manager) cannot create cloud runs (403)
    const viewerRunRes = await fetch(`${server.baseUrl}/v1/cloud/runs`, {
      method: 'POST',
      headers: { ...viewerJson, 'Idempotency-Key': 'viewer-denied-run' },
      body: JSON.stringify({ deploymentId: agencyDeploymentId, projectId: projectAId, input: { task: 'nope' } }),
    });
    expect(viewerRunRes.status).toBe(403);

    // Owner creates idempotent agency run via POST /v1/cloud/runs -> creates run, outbox, cloud task, and queue dispatch
    const createRun1 = await fetch(`${server.baseUrl}/v1/cloud/runs`, {
      method: 'POST',
      headers: { ...ownerJson, 'Idempotency-Key': 'ca-run-idem-1' },
      body: JSON.stringify({ deploymentId: agencyDeploymentId, projectId: projectAId, input: { prompt: 'Add unit tests' } }),
    });
    expect(createRun1.status).toBe(201);
    const run = (await createRun1.json()) as { id: string; status: string };
    expect(run.status).toBe('queued');
    expect(runQueue.enqueued.some((entry) => entry.runId === run.id)).toBe(true);
    expect(await dataSource.getRepository(CloudRunOutboxEntity).countBy({ runId: run.id })).toBe(1);

    // Replay with same Idempotency-Key returns same run without duplicating outbox
    const createRun2 = await fetch(`${server.baseUrl}/v1/cloud/runs`, {
      method: 'POST',
      headers: { ...ownerJson, 'Idempotency-Key': 'ca-run-idem-1' },
      body: JSON.stringify({ deploymentId: agencyDeploymentId, projectId: projectAId, input: { prompt: 'Add unit tests' } }),
    });
    expect(createRun2.status).toBe(201);
    expect(((await createRun2.json()) as { id: string }).id).toBe(run.id);
    expect(await dataSource.getRepository(CloudRunOutboxEntity).countBy({ runId: run.id })).toBe(1);

    // HTTP & tRPC task listing + project-level visibility enforcement
    const httpTasksRes = await fetch(`${server.baseUrl}/v1/cloud/tasks?agencyId=${agencyId}`, { headers: ownerAuth });
    expect(httpTasksRes.status).toBe(200);
    const httpTasks = ((await httpTasksRes.json()) as { tasks: Array<{ id: string; cloudRunId: string; status: string }> }).tasks;
    expect(httpTasks).toHaveLength(1);
    const taskId = httpTasks[0].id;
    expect(httpTasks[0].cloudRunId).toBe(run.id);
    expect(httpTasks[0].status).toBe('pending');

    const ownerTrpc = createTrpcClient(server.baseUrl, ownerAuth);
    const trpcTasks = await ownerTrpc.cloudTasks.listByAgency.query({ agencyId });
    expect(trpcTasks).toHaveLength(1);
    expect(trpcTasks[0].id).toBe(taskId);

    // Non-member in same tenant sees 0 tasks and gets 403 on comments
    const outsiderTasksRes = await fetch(`${server.baseUrl}/v1/cloud/tasks?agencyId=${agencyId}`, { headers: outsiderAuth });
    expect(outsiderTasksRes.status).toBe(200);
    expect(((await outsiderTasksRes.json()) as { tasks: unknown[] }).tasks).toEqual([]);
    expect((await fetch(`${server.baseUrl}/v1/cloud/tasks/${taskId}/comments`, { headers: outsiderAuth })).status).toBe(403);

    // Foreign tenant gets 404 on run and task comments
    expect((await fetch(`${server.baseUrl}/v1/cloud/runs/${run.id}`, { headers: foreignAuth })).status).toBe(404);
    expect((await fetch(`${server.baseUrl}/v1/cloud/tasks/${taskId}/comments`, { headers: foreignAuth })).status).toBe(404);

    // Comments: owner posts user comment, agent appends comment, viewer can read (200) but cannot post (403)
    const postCommentRes = await fetch(`${server.baseUrl}/v1/cloud/tasks/${taskId}/comments`, {
      method: 'POST',
      headers: ownerJson,
      body: JSON.stringify({ body: 'Please cover edge cases', authorName: 'Owner A' }),
    });
    expect(postCommentRes.status).toBe(201);
    await server.moduleRef.get(CloudTaskService).appendAgentComment({
      cloudRunId: run.id,
      stepId: randomUUID(),
      authorName: 'Coder Agent',
      body: 'Added edge case coverage',
    });

    expect(
      (
        await fetch(`${server.baseUrl}/v1/cloud/tasks/${taskId}/comments`, {
          method: 'POST',
          headers: viewerJson,
          body: JSON.stringify({ body: 'Viewer write blocked' }),
        })
      ).status,
    ).toBe(403);

    const viewerCommentsRes = await fetch(`${server.baseUrl}/v1/cloud/tasks/${taskId}/comments`, { headers: viewerAuth });
    expect(viewerCommentsRes.status).toBe(200);
    const viewerComments = ((await viewerCommentsRes.json()) as { comments: Array<{ authorType: string; body: string }> }).comments;
    expect(viewerComments.map((comment) => comment.authorType)).toEqual(['user', 'agent']);

    const trpcComments = await ownerTrpc.cloudTasks.listTaskComments.query({ taskId });
    expect(trpcComments).toHaveLength(2);

    // Simulate run failure -> projection updates task to failed -> HTTP retry resets task & run to pending/queued
    await dataSource.getRepository(CloudRunEntity).update(run.id, { status: 'failed', outcome: { code: 'SIMULATED_FAILURE' }, terminalAt: new Date() });
    const projected = await server.moduleRef.get(CloudTaskService).syncFromRunStatus(run.id, 'failed', { code: 'SIMULATED_FAILURE' });
    expect(projected?.status).toBe('failed');

    const retryRes = await fetch(`${server.baseUrl}/v1/cloud/tasks/${taskId}/retry`, {
      method: 'POST',
      headers: ownerAuth,
    });
    expect(retryRes.status).toBe(201);
    const retried = (await retryRes.json()) as { task: { status: string }; run: { status: string } };
    expect(retried.task.status).toBe('pending');
    expect(retried.run.status).toBe('queued');
  });

  it('exercises webhook management, secret rotation overlap, ingress validation, idempotency, and disablement', async () => {
    const ownerJson = { Authorization: `Bearer ${ownerToken}`, 'X-Lilka-Tenant-Id': tenantAId, 'content-type': 'application/json' };
    const ownerAuth = { Authorization: `Bearer ${ownerToken}`, 'X-Lilka-Tenant-Id': tenantAId };

    const createRes = await fetch(`${server.baseUrl}/v1/webhooks`, {
      method: 'POST',
      headers: ownerJson,
      body: JSON.stringify({
        deploymentRevisionId: agencyRevisionId,
        projectId: projectAId,
        provider: 'generic',
        mapping: { summary: 'alert.title', severity: 'alert.level' },
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { endpoint: { id: string; publicId: string }; secret: string };
    expect(created.secret.startsWith('whsec_')).toBe(true);
    expect('secretHash' in created.endpoint).toBe(false);

    // List endpoints never exposes secretHash
    const listRes = await fetch(`${server.baseUrl}/v1/webhooks`, { headers: ownerAuth });
    expect(listRes.status).toBe(200);
    expect(JSON.stringify(await listRes.json())).not.toContain('secretHash');

    // Preview payload mapping
    const previewRes = await fetch(`${server.baseUrl}/v1/webhooks/${created.endpoint.id}/test`, {
      method: 'POST',
      headers: ownerJson,
      body: JSON.stringify({ alert: { title: 'High latency', level: 'sev2' } }),
    });
    expect(previewRes.status).toBe(201);
    expect(await previewRes.json()).toEqual({ canonicalInput: { summary: 'High latency', severity: 'sev2' } });

    // Rotate secret with overlap window so both old and new secrets work during rollover
    const rotateRes = await fetch(`${server.baseUrl}/v1/webhooks/${created.endpoint.id}/rotate-secret`, {
      method: 'POST',
      headers: ownerJson,
      body: JSON.stringify({ overlapSeconds: 300 }),
    });
    expect(rotateRes.status).toBe(201);
    const rotated = (await rotateRes.json()) as { secret: string };
    expect(rotated.secret).not.toBe(created.secret);

    const hookUrl = `${server.baseUrl}/v1/hooks/${created.endpoint.publicId}`;

    // Non-JSON content-type -> 415; missing bearer -> 401; wrong secret -> 401
    expect(
      (await fetch(hookUrl, { method: 'POST', headers: { 'content-type': 'text/plain', Authorization: `Bearer ${rotated.secret}` }, body: 'hi' })).status,
    ).toBe(415);
    expect((await fetch(hookUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status).toBe(401);
    expect(
      (
        await fetch(hookUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json', Authorization: 'Bearer whsec_invalid' },
          body: '{}',
        })
      ).status,
    ).toBe(401);

    // Previous secret succeeds during overlap window & dispatches run + task mirror (202)
    const ingest1Res = await fetch(hookUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        Authorization: `Bearer ${created.secret}`,
        'x-event-id': 'evt-overlap-1',
      },
      body: JSON.stringify({ alert: { title: 'Disk full', level: 'sev1' } }),
    });
    expect(ingest1Res.status).toBe(202);
    const delivery1 = (await ingest1Res.json()) as { deliveryId: string; runId: string; duplicate: boolean };
    expect(delivery1.duplicate).toBe(false);
    expect(delivery1.runId).toBeString();

    // Duplicate event id with new secret is idempotent
    const ingestDupRes = await fetch(hookUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        Authorization: `Bearer ${rotated.secret}`,
        'x-event-id': 'evt-overlap-1',
      },
      body: JSON.stringify({ alert: { title: 'Disk full', level: 'sev1' } }),
    });
    expect(ingestDupRes.status).toBe(202);
    const deliveryDup = (await ingestDupRes.json()) as { runId: string; duplicate: boolean };
    expect(deliveryDup.duplicate).toBe(true);
    expect(deliveryDup.runId).toBe(delivery1.runId);

    // Delivery history omits raw payload
    const historyRes = await fetch(`${server.baseUrl}/v1/webhooks/${created.endpoint.id}/deliveries`, { headers: ownerAuth });
    expect(historyRes.status).toBe(200);
    const history = (await historyRes.json()) as Array<Record<string, unknown>>;
    expect(history).toHaveLength(1);
    expect('payload' in history[0]).toBe(false);

    // Disable endpoint -> subsequent ingress returns 404
    const disableRes = await fetch(`${server.baseUrl}/v1/webhooks/${created.endpoint.id}/disable`, {
      method: 'POST',
      headers: ownerAuth,
    });
    expect(disableRes.status).toBe(201);
    expect(
      (
        await fetch(hookUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json', Authorization: `Bearer ${rotated.secret}`, 'x-event-id': 'evt-after-disable' },
          body: '{}',
        })
      ).status,
    ).toBe(404);
  });

  it('enforces callback egress SSRF/allowlist rules, HMAC signature verification, and signed artifact tenant boundaries', async () => {
    const egress = server.moduleRef.get(EgressPolicyService);
    const security = server.moduleRef.get(WebhookSecurityService);
    const callbacks = server.moduleRef.get(CallbackService);

    await expect(egress.assertAllowed('http://hooks.example.com/cb', ['hooks.example.com'])).rejects.toThrow('HTTPS');
    await expect(egress.assertAllowed('https://user:pass@hooks.example.com/cb', ['hooks.example.com'])).rejects.toThrow('HTTPS');
    await expect(egress.assertAllowed('https://evil.example.net/cb', ['hooks.example.com'])).rejects.toThrow('not allowlisted');
    await expect(egress.assertAllowed('https://127.0.0.1/cb', ['127.0.0.1'])).rejects.toThrow('Private and metadata');
    await expect(egress.assertAllowed('https://169.254.169.254/latest/meta-data', ['169.254.169.254'])).rejects.toThrow('Private and metadata');
    await expect(egress.assertAllowed('https://10.0.0.5/internal', ['10.0.0.5'])).rejects.toThrow('Private and metadata');

    await expect(
      callbacks.deliver('https://127.0.0.1/cb', ['127.0.0.1'], 'cb-secret', {
        version: 1,
        runId: randomUUID(),
        deliveryId: randomUUID(),
        status: 'completed',
        correlationId: randomUUID(),
      }),
    ).rejects.toThrow('Private and metadata');

    const nowSec = Math.floor(Date.now() / 1000);
    const body = JSON.stringify({ version: 1, status: 'completed' });
    const sig = security.sign('cb-secret', nowSec, body);
    expect(security.verifySignature('cb-secret', nowSec, body, sig, nowSec * 1000)).toBe(true);
    expect(security.verifySignature('cb-secret', nowSec, `${body} `, sig, nowSec * 1000)).toBe(false);
    expect(security.verifySignature('cb-secret', nowSec - 600, body, sig, nowSec * 1000)).toBe(false);

    // LocalCloudArtifactStore signed download rejects foreign tenant & tampered token
    const store = new LocalCloudArtifactStore(path.join(artifactRoot, 'signed-store'), randomBytes(32));
    const stored = await store.put(tenantAId, 'run-1', Buffer.from('artifact-payload'));
    const token = store.sign(stored.objectKey, tenantAId, 60);
    expect(Buffer.from(await store.download(token, tenantAId)).toString()).toBe('artifact-payload');
    await expect(store.download(token, tenantBId)).rejects.toThrow();
    await expect(store.download(`${token}tampered`, tenantAId)).rejects.toThrow();
  });

  it('enforces runner trust allowlists, executes portable runtime end-to-end with secret redaction, and reports runner health', async () => {
    const trustedTenant = tenantAId;
    const trustedDigest = `sha256:${'c'.repeat(64)}`;
    const prevRunnerEnv = {
      REDIS_URL: process.env.REDIS_URL,
      RUNNER_TRUSTED_TENANT_IDS: process.env.RUNNER_TRUSTED_TENANT_IDS,
      RUNNER_TRUSTED_ARTIFACT_DIGESTS: process.env.RUNNER_TRUSTED_ARTIFACT_DIGESTS,
      CLOUD_MULTI_TENANT_EXECUTION_ENABLED: process.env.CLOUD_MULTI_TENANT_EXECUTION_ENABLED,
      RUNNER_POLL_MS: process.env.RUNNER_POLL_MS,
    };

    try {
      // Fail-closed trust policy checks
      process.env.RUNNER_TRUSTED_TENANT_IDS = trustedTenant;
      process.env.RUNNER_TRUSTED_ARTIFACT_DIGESTS = trustedDigest;
      process.env.CLOUD_MULTI_TENANT_EXECUTION_ENABLED = 'false';

      expect(() => assertTrustedRunnerJob({ tenantId: trustedTenant, artifactDigest: trustedDigest })).not.toThrow();
      expect(() => assertTrustedRunnerJob({ tenantId: tenantBId, artifactDigest: trustedDigest })).toThrow('not allowlisted');
      expect(() => assertTrustedRunnerJob({ tenantId: trustedTenant, artifactDigest: `sha256:${'d'.repeat(64)}` })).toThrow('not allowlisted');

      process.env.CLOUD_MULTI_TENANT_EXECUTION_ENABLED = 'true';
      expect(() => assertTrustedRunnerJob({ tenantId: trustedTenant, artifactDigest: trustedDigest })).toThrow('not a multi-tenant isolation boundary');
      process.env.CLOUD_MULTI_TENANT_EXECUTION_ENABLED = 'false';

      // RunnerLoopService + PortableTrustedRunnerExecution vertical execution
      const emittedEvents: Array<{ type: string; payload: Record<string, unknown> }> = [];
      const eventStream = new CloudEventStream(new InMemoryCloudStore());
      const contextLoader = new (class extends PortableExecutionContextLoader {
        async load() {
          return {
            snapshot: {
              kind: 'agency' as const,
              systemPrompt: 'Execute coding workflow',
              entryStepId: 'plan',
              steps: [
                {
                  id: 'plan',
                  prompt: 'Plan change',
                  allowedNextStepIds: ['verify'],
                  tool: { name: 'inspect_repo', input: { path: 'src' } },
                },
                {
                  id: 'verify',
                  prompt: 'Confirm tests pass',
                  allowedNextStepIds: [],
                  qualityGate: { includes: 'VERIFIED' },
                  maxAttempts: 2,
                },
              ],
            },
            input: { issue: 'Fix bug #42' },
            model: {
              generate: async ({ prompt }: { prompt: string }) => ({
                text: prompt.includes('Confirm tests pass') ? 'All checks VERIFIED' : 'Planned fix with inspect_repo',
                usage: { inputTokens: 12, outputTokens: 8 },
              }),
            },
            tools: new Map([
              [
                'inspect_repo',
                {
                  call: async (_name: string, input: unknown) => ({ files: ['index.ts'], input }),
                },
              ],
            ]),
            emit: async (type: string, payload: Record<string, unknown>) => {
              const event = eventStream.append('run-loop-1', type, { ...payload, authorization: 'Bearer should-redact' });
              emittedEvents.push({ type: event.type, payload: event.payload });
            },
          };
        }
      })();

      const execution = new PortableTrustedRunnerExecution(contextLoader, [trustedTenant], [trustedDigest]);
      const publishedArtifacts: PublishedRunnerArtifact[] = [];
      const publisher = new (class extends RunnerArtifactPublisher {
        async publish(_job: CloudJobEnvelope, artifacts: Array<{ name: string; mimeType: string; bytes: Uint8Array }>) {
          for (const item of artifacts) {
            publishedArtifacts.push({ id: randomUUID(), name: item.name, mimeType: item.mimeType, size: item.bytes.byteLength, checksum: 'sha256:test' });
          }
          return publishedArtifacts;
        }
      })();

      const transitions: CloudRunState[] = [];
      let completedPayload: { status: CloudRunState; outcome: Record<string, unknown>; usage: Record<string, number> } | undefined;
      let resolveDone!: () => void;
      const done = new Promise<void>((resolve) => {
        resolveDone = resolve;
      });
      let claimedOnce = false;

      const jobEnvelope: CloudJobEnvelope = {
        schemaVersion: 1,
        runId: randomUUID(),
        tenantId: trustedTenant,
        deploymentId: agencyDeploymentId,
        deploymentRevisionId: agencyRevisionId,
        artifactDigest: trustedDigest,
        inputRef: 'inline:sha256:test',
        limits: { durationMs: 10_000, memoryMiB: 256, cpuMillis: 1000, deadline: new Date(Date.now() + 10_000).toISOString() },
        attempt: 1,
        correlationId: randomUUID(),
      };

      const jobRepo = new (class extends RunnerJobRepository {
        async claimNext(): Promise<ClaimedRunnerJob | null> {
          if (claimedOnce) return null;
          claimedOnce = true;
          return { job: jobEnvelope, attemptId: randomUUID(), outboxId: randomUUID() };
        }
        async transition(_runId: string, _attemptId: string, _runnerId: string, status: CloudRunState) {
          transitions.push(status);
        }
        async heartbeat() {
          return true;
        }
        async isCancellationRequested() {
          return false;
        }
        async recordModelUsage() {}
        async complete(
          _runId: string,
          _attemptId: string,
          _runnerId: string,
          status: CloudRunState,
          outcome: Record<string, unknown>,
          usage: Record<string, number>,
        ) {
          completedPayload = { status, outcome, usage };
          resolveDone();
        }
        async recoverStale() {
          return 0;
        }
      })();

      process.env.REDIS_URL = 'redis://127.0.0.1:6379';
      process.env.RUNNER_POLL_MS = '25';
      const loop = new RunnerLoopService(jobRepo, execution, publisher);
      const runnerHealth = new RunnerHealthController(loop);

      expect(runnerHealth.health()).toEqual({ status: 'ok', service: 'lilka-runner' });
      expect(runnerHealth.ready().status).toBe('ready');
      expect(runnerHealth.metrics()).toContain('lilka_runner_ready 1');

      loop.onApplicationBootstrap();
      try {
        await Promise.race([done, new Promise((_, reject) => setTimeout(() => reject(new Error('Runner loop timed out')), 5_000))]);
      } finally {
        await loop.onApplicationShutdown();
      }

      expect(transitions).toEqual(['provisioning', 'running']);
      expect(completedPayload?.status).toBe('succeeded');
      expect(completedPayload?.outcome.output).toBe('All checks VERIFIED');
      expect(completedPayload?.usage.inputTokens).toBe(24);
      expect(completedPayload?.usage.outputTokens).toBe(16);
      expect(publishedArtifacts.map((a) => a.name)).toEqual(['result.json']);
      expect(emittedEvents.length).toBeGreaterThanOrEqual(4);
      expect(JSON.stringify(emittedEvents)).not.toContain('should-redact');
      expect(JSON.stringify(emittedEvents)).toContain('[REDACTED]');
    } finally {
      for (const [key, value] of Object.entries(prevRunnerEnv)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
});
