import 'reflect-metadata';
import { afterAll, beforeAll, expect, it } from 'bun:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { APP_FILTER } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { DataSource } from 'typeorm';
import { AuthModule } from '@/server/api/auth/auth.module';
import { ApiAccessTokenService } from '@/server/api/auth/domain/services/api-access-token.service';
import { BillingModule } from '@/server/api/billing/billing.module';
import { BillingRepository } from '@/server/api/billing/domain/repositories/billing.repository';
import { API_ENTITIES } from '@/server/api/database/entities.registry';
import { API_MIGRATIONS } from '@/server/api/database/migrations.registry';
import { ProjectRepository } from '@/server/api/projects/domain/repositories/project.repository';
import { ProjectsModule } from '@/server/api/projects/projects.module';
import { ApiHttpExceptionMiddleware } from '@/server/api/shared/api-http-exception.middleware';
import { PublicApiExceptionFilter } from '@/server/api/shared/public-api-exception.filter';
import { formatPublicApiTrpcError } from '@/server/api/shared/public-trpc-error.formatter';
import { SecretVaultPort } from '@/server/api/shared/secrets/secret-vault.service';
import { TenantRepository } from '@/server/api/tenancy/domain/repositories/tenant.repository';
import { TenancyModule } from '@/server/api/tenancy/tenancy.module';
import { UserEntity } from '@/server/api/users/domain/entities/user.entity';
import { MarketplaceTrpcContext } from '@/server/api/users/inbound/middlewares/marketplace-trpc.context';
import { UsersModule } from '@/server/api/users/users.module';
import { CloudModule } from '@/server/apps/coding-agents/cloud/cloud.module';
import type { CloudManifest } from '@/server/apps/coding-agents/cloud/domain/cloud-manifest';
import { CloudRunQueuePort, type QueuedCloudRun } from '@/server/apps/coding-agents/cloud/domain/cloud-ports';
import { CallbackService, type RunCallbackPayload } from '@/server/apps/coding-agents/cloud/domain/services/callback.service';
import { CallbackWorkerService } from '@/server/apps/coding-agents/cloud/domain/services/callback-worker.service';
import { CloudKillSwitchService } from '@/server/apps/coding-agents/cloud/domain/services/cloud-kill-switch.service';
import { CloudRunBillingService } from '@/server/apps/coding-agents/cloud/domain/services/cloud-run-billing.service';
import { LocalCloudArtifactStore } from '@/server/apps/coding-agents/cloud/outbound/local-cloud-artifact.store';
import { CloudTasksModule } from '@/server/apps/coding-agents/cloud-tasks/cloud-tasks.module';
import { CloudTaskProjectionService } from '@/server/apps/coding-agents/cloud-tasks/domain/services/cloud-task-projection.service';
import { CodingAgentsHealthController } from '@/server/apps/coding-agents/coding-agents-health.controller';
import { LocalRunnerArtifactPublisher } from '@/server/apps/coding-agents/runner/outbound/local-runner-artifact.publisher';
import { TypeOrmRunnerJobRepository } from '@/server/apps/coding-agents/runner/outbound/typeorm-runner-job.repository';
import { packHarnessDirectory } from '@/server/shared/cloud/cloud-lilka-bundle';
import { DatabaseReadinessService } from '@/server/shared/modules/runtime/database-readiness.service';
import { PortableAgencyCodec, PortableAgentCodec } from '@/server/shared/portable/portable-resource.codecs';
import { requireOrSkipPostgresDescribe, resolvePostgresUrl } from '../../../harnesses/postgres.harness';

const JWT_SECRET = 'coding-agents-pg-vertical-jwt-secret-32-chars';

class RecordingCloudRunQueue extends CloudRunQueuePort {
  readonly enqueued: QueuedCloudRun[] = [];
  async enqueue(job: QueuedCloudRun): Promise<void> {
    this.enqueued.push(job);
  }
}

async function createPortableAgencyBundle(agencyId: string, agentId: string): Promise<Buffer> {
  const dir = await mkdtemp(path.join(tmpdir(), 'lilka-ca-pg-bundle-'));
  try {
    await writeFile(path.join(dir, 'config.yaml'), 'schema: 1\n', 'utf8');
    await mkdir(path.join(dir, 'agents', agentId), { recursive: true });
    await writeFile(
      path.join(dir, 'agents', agentId, 'agent.md'),
      PortableAgentCodec.serialize({
        metadata: { id: agentId, name: 'PG Coder Agent', description: 'PostgreSQL coding agent', enabled: true },
        systemPrompt: 'Execute coding tasks cleanly.',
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
        metadata: { id: agencyId, name: 'PG Code Pipeline', description: 'PostgreSQL vertical agency', version: 1 },
        config: {
          entryStepId: 'implement',
          output: { format: 'md', path: null },
          steps: [
            {
              id: 'implement',
              name: 'Implement',
              description: 'Implement task',
              kind: 'normal',
              agentRef: `agent:${agentId}`,
              subAgencyRef: null,
              parentId: null,
              allowedNextStepIds: ['finish'],
              maxRetries: 1,
            },
            {
              id: 'finish',
              name: 'Finish',
              description: 'Complete task',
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

const suite = requireOrSkipPostgresDescribe();

suite('Coding Agents vertical integration (PostgreSQL migrations, control plane, runner, callbacks & isolation)', () => {
  const databaseName = `lilka_ca_vert_${randomUUID().replaceAll('-', '')}`;
  const agencyId = randomUUID();
  const agentId = 'pg-coder';
  const runQueue = new RecordingCloudRunQueue();
  const deliveredCallbacks: Array<{ url: string; allowedDomains: string[]; secret: string; payload: RunCallbackPayload }> = [];

  let admin: DataSource;
  let db: DataSource;
  let app: NestFastifyApplication;
  let baseUrl: string;
  let artifactRoot: string;

  let ownerUserId = '';
  let tenantAId = '';
  let tenantBId = '';
  let projectAId = '';
  let ownerToken = '';
  let foreignToken = '';
  let artifactDigest = '';
  let deploymentId = '';
  let revisionId = '';

  const savedEnv = {
    API_DEV_AUTH: process.env.API_DEV_AUTH,
    API_JWT_SECRET: process.env.API_JWT_SECRET,
    CLOUD_BACKGROUND_JOBS_ENABLED: process.env.CLOUD_BACKGROUND_JOBS_ENABLED,
    CLOUD_ARTIFACT_PATH: process.env.CLOUD_ARTIFACT_PATH,
    CLOUD_VAULT_PATH: process.env.CLOUD_VAULT_PATH,
    CLOUD_VAULT_MASTER_KEY: process.env.CLOUD_VAULT_MASTER_KEY,
    RUNNER_TRUSTED_TENANT_IDS: process.env.RUNNER_TRUSTED_TENANT_IDS,
    RUNNER_TRUSTED_ARTIFACT_DIGESTS: process.env.RUNNER_TRUSTED_ARTIFACT_DIGESTS,
    CLOUD_MULTI_TENANT_EXECUTION_ENABLED: process.env.CLOUD_MULTI_TENANT_EXECUTION_ENABLED,
  };

  beforeAll(async () => {
    const adminUrl = resolvePostgresUrl()!;
    const parsed = new URL(adminUrl);
    parsed.pathname = '/postgres';
    admin = new DataSource({ type: 'postgres', url: parsed.toString(), ssl: false });
    await admin.initialize();
    await admin.query(`CREATE DATABASE "${databaseName}"`);

    parsed.pathname = `/${databaseName}`;
    const testDatabaseUrl = parsed.toString();

    db = new DataSource({
      type: 'postgres',
      url: testDatabaseUrl,
      ssl: false,
      entities: API_ENTITIES,
      migrations: API_MIGRATIONS,
    });
    await db.initialize();
    await db.runMigrations();

    artifactRoot = await mkdtemp(path.join(tmpdir(), 'lilka-ca-pg-artifacts-'));
    delete process.env.API_DEV_AUTH;
    process.env.API_JWT_SECRET = JWT_SECRET;
    process.env.CLOUD_BACKGROUND_JOBS_ENABLED = 'false';
    process.env.CLOUD_ARTIFACT_PATH = artifactRoot;
    process.env.CLOUD_VAULT_PATH = path.join(artifactRoot, 'vault');
    process.env.CLOUD_VAULT_MASTER_KEY = randomBytes(32).toString('base64');
    process.env.CLOUD_MULTI_TENANT_EXECUTION_ENABLED = 'false';

    const moduleRef = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot({
          type: 'postgres',
          url: testDatabaseUrl,
          ssl: false,
          autoLoadEntities: true,
          synchronize: false,
        }),
        TRPCModule.forRoot({
          context: MarketplaceTrpcContext,
          globalMiddlewares: [ApiHttpExceptionMiddleware],
          errorFormatter: formatPublicApiTrpcError,
        }),
        LoggerModule.forRoot({
          pinoHttp: {
            level: 'silent',
            redact: { paths: ['req.headers.authorization', 'req.headers.cookie'], censor: '[REDACTED]' },
          },
        }),
        AuthModule,
        UsersModule,
        TenancyModule,
        ProjectsModule,
        BillingModule,
        CloudTasksModule,
        CloudModule,
      ],
      controllers: [CodingAgentsHealthController],
      providers: [ApiHttpExceptionMiddleware, DatabaseReadinessService, MarketplaceTrpcContext, { provide: APP_FILTER, useClass: PublicApiExceptionFilter }],
    })
      .overrideProvider(CloudRunQueuePort)
      .useValue(runQueue)
      .overrideProvider(CallbackService)
      .useValue({
        deliver: async (url: string, allowedDomains: string[], secret: string, payload: RunCallbackPayload) => {
          deliveredCallbacks.push({ url, allowedDomains, secret, payload });
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        },
      })
      .compile();

    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), { logger: false });
    await app.init();
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address() as { port: number };
    baseUrl = `http://127.0.0.1:${address.port}`;

    const users = db.getRepository(UserEntity);
    const owner = await users.save(
      users.create({ externalIdentity: 'ca-pg|owner', displayName: 'PG Owner', email: 'pg-owner@ca.invalid', avatarUrl: null, bio: null }),
    );
    const foreign = await users.save(
      users.create({ externalIdentity: 'ca-pg|foreign', displayName: 'PG Foreign', email: 'pg-foreign@ca.invalid', avatarUrl: null, bio: null }),
    );
    ownerUserId = owner.id;

    const tenants = moduleRef.get(TenantRepository);
    const tenantA = await tenants.createOrganization(owner.id, 'PG Coding Agents Org');
    const tenantB = await tenants.ensurePersonal(foreign.id, foreign.displayName);
    tenantAId = tenantA.id;
    tenantBId = tenantB.id;

    await moduleRef.get(BillingRepository).upsertProviderSubscription({
      tenantId: tenantAId,
      providerSubscriptionId: 'sub_ca_pg_team',
      planCode: 'team',
      status: 'active',
      providerCreatedAt: new Date(),
    });

    const project = await moduleRef
      .get(ProjectRepository)
      .createWithOwnerMember({ tenantId: tenantAId, name: 'PG Cloud Repo', visibility: 'shared', ownerId: ownerUserId, snapshot: {}, version: 1 }, ownerUserId);
    projectAId = project.id;

    const tokens = moduleRef.get(ApiAccessTokenService);
    ownerToken = await tokens.signAccessToken({ sub: owner.externalIdentity, name: owner.displayName, email: owner.email });
    foreignToken = await tokens.signAccessToken({ sub: foreign.externalIdentity, name: foreign.displayName, email: foreign.email });
  });

  afterAll(async () => {
    await app?.close();
    await db?.destroy();
    if (admin?.isInitialized) {
      await admin.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND pid <> pg_backend_pid()`, [databaseName]);
      await admin.query(`DROP DATABASE IF EXISTS "${databaseName}"`);
      await admin.destroy();
    }
    if (artifactRoot) await rm(artifactRoot, { recursive: true, force: true });
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('publishes, activates via PG FOR UPDATE, cancels, retries, and executes through TypeOrmRunnerJobRepository + LocalRunnerArtifactPublisher', async () => {
    const ownerJson = { Authorization: `Bearer ${ownerToken}`, 'X-Lilka-Tenant-Id': tenantAId, 'content-type': 'application/json' };
    const ownerAuth = { Authorization: `Bearer ${ownerToken}`, 'X-Lilka-Tenant-Id': tenantAId };
    const foreignAuth = { Authorization: `Bearer ${foreignToken}`, 'X-Lilka-Tenant-Id': tenantBId };

    const manifest: CloudManifest = {
      schemaVersion: 2,
      runtime: { name: 'lilka', version: '1.0.0', entrypoint: 'index.ts' },
      target: { kind: 'agency', id: agencyId },
    };
    const bundleBytes = await createPortableAgencyBundle(agencyId, agentId);
    const publishRes = await fetch(`${baseUrl}/v1/cloud/artifacts`, {
      method: 'POST',
      headers: ownerJson,
      body: JSON.stringify({
        manifest,
        source: {
          kind: 'agency',
          value: {
            id: agencyId,
            name: 'PG Code Pipeline',
            description: 'PostgreSQL vertical agency',
            entryStepId: 'implement',
            steps: [
              {
                id: 'implement',
                name: 'Implement',
                prompt: 'Implement task',
                agent: { id: agentId, name: 'PG Coder', description: 'Codes', systemPrompt: 'Execute coding tasks cleanly.' },
                allowedNextStepIds: ['finish'],
              },
              {
                id: 'finish',
                name: 'Finish',
                prompt: 'Complete task',
                agent: { id: agentId, name: 'PG Coder', description: 'Codes', systemPrompt: 'Execute coding tasks cleanly.' },
                allowedNextStepIds: [],
                stepKind: 'final',
              },
            ],
          },
        },
        sourceVersion: '1.0.0',
        bundle: { encoding: 'base64', bytes: bundleBytes.toString('base64') },
      }),
    });
    expect(publishRes.status).toBe(201);
    const artifact = (await publishRes.json()) as { digest: string; status: string };
    expect(artifact.status).toBe('approved');
    artifactDigest = artifact.digest;

    const depRes = await fetch(`${baseUrl}/v1/cloud/deployments`, {
      method: 'POST',
      headers: ownerJson,
      body: JSON.stringify({ name: 'PG Coding Pipeline' }),
    });
    expect(depRes.status).toBe(201);
    deploymentId = ((await depRes.json()) as { id: string }).id;

    const revRes = await fetch(`${baseUrl}/v1/cloud/deployments/${deploymentId}/revisions`, {
      method: 'POST',
      headers: ownerJson,
      body: JSON.stringify({ artifactDigest, policy: {}, bindings: {} }),
    });
    expect(revRes.status).toBe(201);
    revisionId = ((await revRes.json()) as { id: string }).id;

    // Real PostgreSQL FOR UPDATE activation
    const activateRes = await fetch(`${baseUrl}/v1/cloud/deployments/${deploymentId}/activate`, {
      method: 'POST',
      headers: ownerJson,
      body: JSON.stringify({ revisionId }),
    });
    expect(activateRes.status).toBe(201);
    expect(((await activateRes.json()) as { activeRevisionId: string; status: string }).activeRevisionId).toBe(revisionId);

    // Agency run via JSONB manifest target lookup
    const agencyRunRes = await fetch(`${baseUrl}/v1/cloud/agencies/${agencyId}/runs`, {
      method: 'POST',
      headers: { ...ownerJson, 'Idempotency-Key': 'pg-agency-run-1' },
      body: JSON.stringify({ projectId: projectAId, payload: { task: 'Refactor module' } }),
    });
    expect(agencyRunRes.status).toBe(201);
    const { run, cloudTask } = (await agencyRunRes.json()) as { run: { id: string; status: string }; cloudTask: { id: string; status: string } };
    expect(run.status).toBe('queued');
    expect(cloudTask.status).toBe('pending');

    // Cancel queued task via PG advisory lock + quota release, then retry
    const cancelRes = await fetch(`${baseUrl}/v1/cloud/tasks/${cloudTask.id}/cancel`, { method: 'POST', headers: ownerAuth });
    expect(cancelRes.status).toBe(201);
    expect(((await cancelRes.json()) as { task: { status: string }; run: { status: string } }).run.status).toBe('cancelled');

    const retryRes = await fetch(`${baseUrl}/v1/cloud/tasks/${cloudTask.id}/retry`, { method: 'POST', headers: ownerAuth });
    expect(retryRes.status).toBe(201);
    expect(((await retryRes.json()) as { task: { status: string }; run: { status: string } }).run.status).toBe('queued');

    // Runner claims the retried run from PostgreSQL outbox, publishes artifact, and completes run + task projection
    process.env.RUNNER_TRUSTED_TENANT_IDS = tenantAId;
    process.env.RUNNER_TRUSTED_ARTIFACT_DIGESTS = artifactDigest;
    const runnerRepo = new TypeOrmRunnerJobRepository(db, app.get(CloudTaskProjectionService), app.get(CloudRunBillingService));
    const claimed = await runnerRepo.claimNext('pg-vertical-runner', 30_000);
    expect(claimed?.job.runId).toBe(run.id);

    await runnerRepo.transition(run.id, claimed!.attemptId, 'pg-vertical-runner', 'provisioning');
    await runnerRepo.transition(run.id, claimed!.attemptId, 'pg-vertical-runner', 'running');

    const artifactPublisher = new LocalRunnerArtifactPublisher(db, new LocalCloudArtifactStore(path.join(artifactRoot, 'runner-out'), randomBytes(32)));
    const published = await artifactPublisher.publish(claimed!.job, [
      { name: 'result.json', mimeType: 'application/json', bytes: new TextEncoder().encode(JSON.stringify({ summary: 'Refactored cleanly' })) },
    ]);
    expect(published).toHaveLength(1);

    await runnerRepo.complete(run.id, claimed!.attemptId, 'pg-vertical-runner', 'succeeded', { output: 'Refactored cleanly', artifacts: published }, {});

    const detailsRes = await fetch(`${baseUrl}/v1/cloud/runs/${run.id}/details`, { headers: ownerAuth });
    expect(detailsRes.status).toBe(200);
    const details = (await detailsRes.json()) as { run: { status: string }; artifacts: Array<{ name: string }> };
    expect(details.run.status).toBe('succeeded');
    expect(details.artifacts.map((item) => item.name)).toEqual(['result.json']);

    // Foreign tenant is denied across runs, details, and artifacts
    expect((await fetch(`${baseUrl}/v1/cloud/runs/${run.id}/details`, { headers: foreignAuth })).status).toBe(404);
    expect((await fetch(`${baseUrl}/v1/cloud/runs/${run.id}/artifacts`, { headers: foreignAuth })).status).toBe(404);
  });

  it('delivers signed callbacks for webhook-triggered runs and enforces kill switches on PostgreSQL', async () => {
    const ownerJson = { Authorization: `Bearer ${ownerToken}`, 'X-Lilka-Tenant-Id': tenantAId, 'content-type': 'application/json' };
    const vault = app.get(SecretVaultPort);
    const secretRef = await vault.put(tenantAId, randomUUID(), 1, 'pg-callback-hmac-secret');

    // Create webhook endpoint with callback configuration
    const createWebhookRes = await fetch(`${baseUrl}/v1/webhooks`, {
      method: 'POST',
      headers: ownerJson,
      body: JSON.stringify({ deploymentRevisionId: revisionId, projectId: projectAId, provider: 'generic', mapping: { issue: 'title' } }),
    });
    expect(createWebhookRes.status).toBe(201);
    const createdWebhook = (await createWebhookRes.json()) as { endpoint: { id: string; publicId: string }; secret: string };

    const updateWebhookRes = await fetch(`${baseUrl}/v1/webhooks/${createdWebhook.endpoint.id}`, {
      method: 'PATCH',
      headers: ownerJson,
      body: JSON.stringify({
        callback: { url: 'https://callbacks.example.invalid/lilka', secretRef, allowedDomains: ['callbacks.example.invalid'] },
      }),
    });
    expect(updateWebhookRes.status).toBe(200);

    // Ingest webhook -> claim & complete run -> run CallbackWorkerService.tick()
    const ingestRes = await fetch(`${baseUrl}/v1/hooks/${createdWebhook.endpoint.publicId}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        Authorization: `Bearer ${createdWebhook.secret}`,
        'x-event-id': 'pg-callback-evt-1',
      },
      body: JSON.stringify({ title: 'Investigate memory spike' }),
    });
    expect(ingestRes.status).toBe(202);
    const { runId } = (await ingestRes.json()) as { runId: string };

    const runnerRepo = new TypeOrmRunnerJobRepository(db, app.get(CloudTaskProjectionService), app.get(CloudRunBillingService));
    const claimed = await runnerRepo.claimNext('pg-callback-runner', 30_000);
    expect(claimed?.job.runId).toBe(runId);
    await runnerRepo.transition(runId, claimed!.attemptId, 'pg-callback-runner', 'provisioning');
    await runnerRepo.transition(runId, claimed!.attemptId, 'pg-callback-runner', 'running');
    await runnerRepo.complete(runId, claimed!.attemptId, 'pg-callback-runner', 'succeeded', { summary: 'Resolved', token: 'secret-value-redacted' }, {});

    const callbackWorker = app.get(CallbackWorkerService);
    expect(await callbackWorker.tick()).toBe(true);
    expect(deliveredCallbacks).toHaveLength(1);
    expect(deliveredCallbacks[0].secret).toBe('pg-callback-hmac-secret');
    expect(deliveredCallbacks[0].payload.runId).toBe(runId);
    expect(deliveredCallbacks[0].payload.status).toBe('completed');
    expect(JSON.stringify(deliveredCallbacks[0].payload)).not.toContain('secret-value-redacted');

    // Kill switch blocks new runs and lifts cleanly
    const killSwitches = app.get(CloudKillSwitchService);
    const activatedSwitch = await killSwitches.activate({
      tenantId: tenantAId,
      scopeType: 'deployment',
      scopeId: deploymentId,
      reason: 'Emergency incident freeze',
      actorId: ownerUserId,
    });
    const blockedRun = await fetch(`${baseUrl}/v1/cloud/runs`, {
      method: 'POST',
      headers: { ...ownerJson, 'Idempotency-Key': 'pg-kill-blocked' },
      body: JSON.stringify({ deploymentId, projectId: projectAId, input: { blocked: true } }),
    });
    expect(blockedRun.status).toBe(400);

    await killSwitches.lift(tenantAId, activatedSwitch.id, ownerUserId);
    const allowedRun = await fetch(`${baseUrl}/v1/cloud/runs`, {
      method: 'POST',
      headers: { ...ownerJson, 'Idempotency-Key': 'pg-kill-lifted' },
      body: JSON.stringify({ deploymentId, projectId: projectAId, input: { resumed: true } }),
    });
    expect(allowedRun.status).toBe(201);
  });
});
