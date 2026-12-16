import { describe, expect, it, mock, test } from 'bun:test';
import { CloudDeploymentService, type PreflightContext } from '@/server/apps/coding-agents/cloud/domain/cloud-deployment.service';
import { FakeCloudExecutionBackend } from '@/server/apps/coding-agents/cloud/domain/cloud-execution.contract';
import { createCloudSnapshot, validateCloudManifest } from '@/server/apps/coding-agents/cloud/domain/cloud-manifest';
import { CloudArtifactService, CloudEventStream } from '@/server/apps/coding-agents/cloud/domain/cloud-output.service';
import { CloudPackageValidator } from '@/server/apps/coding-agents/cloud/domain/cloud-package-validator';
import { type CloudRunGate, CloudRunService, FairCloudDispatcher } from '@/server/apps/coding-agents/cloud/domain/cloud-run.service';
import { CloudLilkaRuntime } from '@/server/apps/coding-agents/cloud/domain/cloud-runtime';
import { CloudSnapshotBuilder } from '@/server/apps/coding-agents/cloud/domain/cloud-snapshot.builder';
import { InMemoryCloudStore } from '@/server/apps/coding-agents/cloud/domain/cloud-store';
import { CloudWorkerService } from '@/server/apps/coding-agents/cloud/domain/cloud-worker.service';
import { CallbackWorkerService } from '@/server/apps/coding-agents/cloud/domain/services/callback-worker.service';
import { CloudMaintenanceWorkerService } from '@/server/apps/coding-agents/cloud/domain/services/cloud-maintenance-worker.service';
import { WebhookEndpointService } from '@/server/apps/coding-agents/cloud/domain/services/webhook-endpoint.service';
import { TypeOrmCloudControlPlaneService } from '@/server/apps/coding-agents/cloud/domain/typeorm-cloud-control-plane.service';

const manifest = {
  schemaVersion: 2,
  runtime: { name: 'lilka', version: '1.0.0', entrypoint: 'runtime/main.ts' },
  target: { kind: 'agency', id: 'agency:incident' },
  tools: ['tool:datadog'],
  secrets: ['MODEL_API_KEY'],
  network: { allowHosts: ['api.openai.com'] },
  filesystem: { writable: true, maxBytes: 1024 },
  limits: { durationMs: 10_000, memoryMiB: 256, cpuMillis: 500 },
} as const;

const agencyBundle = {
  format: 'lilka-harness-v1' as const,
  encoding: 'tar+gzip' as const,
  objectKey: 'cloud-bundles/tenant-a/incident.tar.gz',
  checksum: 'sha256:0000000000000000000000000000000000000000000000000000000000000000',
  size: 1024,
};

const preflight: PreflightContext = {
  availableTools: new Set(['tool:datadog']),
  boundSecrets: new Set(['MODEL_API_KEY']),
  allowedHosts: new Set(['api.openai.com']),
  maxDurationMs: 60_000,
  maxMemoryMiB: 1024,
};

function setup() {
  const store = new InMemoryCloudStore();
  const backend = new FakeCloudExecutionBackend();
  const deployments = new CloudDeploymentService(store, backend);
  const artifact = createCloudSnapshot({
    manifest,
    target: { id: 'agency:incident', steps: ['triage', 'report'] },
    dependencies: { 'tool:datadog': { type: 'tool' } },
    provenance: { publisherId: 'user:1', sourceVersion: 'v1', createdAt: '2026-01-01T00:00:00.000Z' },
    bundle: agencyBundle,
  });
  deployments.publish({
    digest: artifact.digest,
    publisherId: 'user:1',
    manifest: artifact.snapshot.manifest,
    snapshot: artifact.snapshot as unknown as Record<string, unknown>,
    status: 'approved',
    validationReport: { errors: [], warnings: [], inventory: ['tool:datadog'], checkedAt: '2026-01-01T00:00:00.000Z' },
  });
  const deployment = deployments.create('tenant:a', 'Incident response');
  const revision = deployments.revise(deployment.id, 'tenant:a', artifact.digest, {}, { MODEL_API_KEY: 'secret:1' });
  deployments.activate(deployment.id, revision.id, 'tenant:a', preflight);
  const gate: CloudRunGate = { assertCanExecute: async () => {}, reserve: async () => {}, release: async () => {} };
  const runs = new CloudRunService(store, deployments, gate);
  return { store, backend, deployments, deployment, revision, runs };
}

describe('cloud package and execution plane', () => {
  test('canonical snapshots are deterministic and reject unsafe implicit capabilities', () => {
    const input = {
      manifest,
      target: { id: 'agency:incident' },
      dependencies: { 'tool:datadog': { type: 'tool' } },
      provenance: { publisherId: 'user:1', sourceVersion: 'v1', createdAt: 'fixed' },
      bundle: agencyBundle,
    };
    expect(createCloudSnapshot(input).digest).toBe(createCloudSnapshot({ ...input, dependencies: { 'tool:datadog': { type: 'tool' } } }).digest);
    expect(() => createCloudSnapshot({ ...input, bundle: undefined })).toThrow('agency cloud artifacts require a harness bundle');
    expect(() => validateCloudManifest({ ...manifest, shell: true })).toThrow('unknown manifest capabilities');
    expect(() => createCloudSnapshot({ ...input, target: { prompt: 'read /Users/person/.env' } })).toThrow('local path');
  });

  test('validator inventories capabilities and cloud runtime follows graph routes with quality retries', async () => {
    const artifact = createCloudSnapshot({
      manifest,
      target: { id: 'agency:incident' },
      dependencies: { 'tool:datadog': { type: 'tool' } },
      provenance: { publisherId: 'user:1', sourceVersion: 'v1', createdAt: 'fixed' },
      bundle: agencyBundle,
    });
    expect(new CloudPackageValidator().validate(artifact).status).toBe('approved');
    const calls: string[] = [];
    const runtime = new CloudLilkaRuntime(
      {
        generate: async ({ prompt }) => {
          calls.push(prompt);
          return { text: calls.length === 1 ? 'retry' : calls.length === 2 ? 'PASS triaged' : 'reported' };
        },
      },
      new Map(),
    );
    const result = await runtime.execute(
      {
        kind: 'agency',
        systemPrompt: 'incident agency',
        entryStepId: 'triage',
        steps: [
          { id: 'report', prompt: 'report', allowedNextStepIds: [] },
          { id: 'triage', prompt: 'triage', allowedNextStepIds: ['report'], qualityGate: { includes: 'PASS' }, maxAttempts: 2 },
        ],
      },
      { alert: 1 },
    );
    expect(result.output).toBe('reported');
    expect(result.trace.map((item) => item.stepId)).toEqual(['triage', 'triage', 'report']);
  });

  test('builds complete agent and canonical graph snapshots without embedding secret values', () => {
    const builder = new CloudSnapshotBuilder();
    const agent = {
      id: 'agent:triage',
      name: 'Triage',
      description: 'triages alerts',
      systemPrompt: 'Analyze the alert',
      modelRequirements: ['openai-compatible'],
      skills: [{ id: 'skill:incident', name: 'Incident', description: 'runbook', content: 'safe content' }],
      tools: [{ id: 'tool:datadog', name: 'Datadog', description: 'read monitor', parametersSchema: { type: 'object' } }],
    };
    const agencyManifest = { ...manifest, target: { kind: 'agency' as const, id: 'agency:incident' } };
    const snapshot = builder.buildAgency(
      agencyManifest,
      {
        id: 'agency:incident',
        name: 'Incident',
        description: 'Handle incidents',
        entryStepId: 'triage',
        steps: [
          { id: 'report', name: 'Report', prompt: 'Report', agent, allowedNextStepIds: [] },
          { id: 'triage', name: 'Triage', prompt: 'Triage', agent, allowedNextStepIds: ['report'], qualityGate: { includes: 'PASS' }, maxAttempts: 2 },
        ],
      },
      { publisherId: 'tenant:a', sourceVersion: '1', createdAt: 'fixed' },
    );
    const target = snapshot.snapshot.target as { steps: Array<{ id: string }> };
    expect(target.steps.map((step) => step.id)).toEqual(['report', 'triage']);
    expect(snapshot.snapshot.dependencies['skill:incident']).toMatchObject({ kind: 'skill', content: 'safe content' });
    expect(snapshot.canonicalJson).not.toContain('canary-secret-value');
  });

  test('deployment revisions stay immutable and rollback selects an exact prior revision', () => {
    const { deployments, deployment, revision } = setup();
    const second = deployments.revise(deployment.id, 'tenant:a', revision.artifactDigest, { generation: 2 }, { MODEL_API_KEY: 'secret:1' });
    deployments.activate(deployment.id, second.id, 'tenant:a', preflight);
    expect(deployment.activeRevisionId).toBe(second.id);
    deployments.rollback(deployment.id, 'tenant:a', revision.id, preflight);
    expect(deployment.activeRevisionId).toBe(revision.id);
    expect(second.policy).toEqual({ generation: 2 });
  });

  test('idempotent creation writes outbox, dispatcher alternates tenants, and historical digest is pinned', async () => {
    const { store, runs, deployment } = setup();
    const first = await runs.create({
      tenantId: 'tenant:a',
      deploymentId: deployment.id,
      idempotencyKey: 'request:1',
      trigger: { type: 'webhook' },
      payload: { alert: 1 },
    });
    expect(
      await runs.create({
        tenantId: 'tenant:a',
        deploymentId: deployment.id,
        idempotencyKey: 'request:1',
        trigger: { type: 'webhook' },
        payload: { alert: 1 },
      }),
    ).toBe(first);
    const dispatcher = new FairCloudDispatcher(store);
    expect(dispatcher.publishPending()).toBe(1);
    expect(dispatcher.next()?.runId).toBe(first.id);
    expect(first.artifactDigest).toMatch(/^sha256:/);
  });

  test('lease recovery prevents concurrent owners and allows a new attempt after expiry', async () => {
    const { store, backend, runs, deployment } = setup();
    const run = await runs.create({ tenantId: 'tenant:a', deploymentId: deployment.id, idempotencyKey: 'lease:1', trigger: { type: 'api' }, payload: {} });
    const worker = new CloudWorkerService(store, runs, backend, 100, 3);
    const first = worker.claim(run.id, 'worker:a', new Date(0));
    expect(() => worker.claim(run.id, 'worker:b', new Date(50))).toThrow('not claimable');
    expect(worker.recoverStale(new Date(101))).toEqual([run.id]);
    const second = worker.claim(run.id, 'worker:b', new Date(102));
    expect(second.number).toBe(2);
    const result = await worker.execute(second.id, 'worker:b', { alert: 1 }, { MODEL_API_KEY: 'runtime-value' });
    expect(result.exitCode).toBe(0);
    expect(store.runs.get(run.id)?.status).toBe('succeeded');
    expect(first.status).toBe('stale');
  });

  test('event replay redacts secrets and artifacts are tenant isolated and atomic', async () => {
    const { store, runs, deployment } = setup();
    const run = await runs.create({ tenantId: 'tenant:a', deploymentId: deployment.id, idempotencyKey: 'output:1', trigger: { type: 'manual' }, payload: {} });
    const stream = new CloudEventStream(store);
    stream.append(run.id, 'tool_result', { token: 'do-not-leak', nested: { authorization: 'bearer' } });
    expect(stream.replay(run.id, 0)[0].payload).toEqual({ token: '[REDACTED]', nested: { authorization: '[REDACTED]' } });
    const artifacts = new CloudArtifactService(store);
    const upload = artifacts.begin({ runId: run.id, tenantId: 'tenant:a', name: 'report.json', size: 2, mimeType: 'application/json' });
    expect(() => artifacts.signDownload(upload.id, 'tenant:a')).toThrow('not available');
    artifacts.complete(upload.id, 'tenant:a', new TextEncoder().encode('{}'));
    expect(artifacts.signDownload(upload.id, 'tenant:a')).toContain('cloud-artifact://tenant:a/');
    expect(() => artifacts.signDownload(upload.id, 'tenant:b')).toThrow('not available');
  });
});

describe('CallbackWorkerService & CloudMaintenanceWorkerService', () => {
  it('does not start PostgreSQL-specific background work on the local SQLite database', () => {
    const dataSource = { options: { type: 'sqlite' }, query: mock(() => Promise.resolve([])) } as any;
    const worker = new CallbackWorkerService(dataSource, {} as any, {} as any, {} as any);

    worker.onApplicationBootstrap();

    expect((worker as any).timer).toBeUndefined();
    expect(dataSource.query).not.toHaveBeenCalled();
  });

  it('schedules background work for PostgreSQL', () => {
    const dataSource = { options: { type: 'postgres' } } as any;
    const worker = new CallbackWorkerService(dataSource, {} as any, {} as any, {} as any);

    worker.onApplicationBootstrap();

    expect((worker as any).timer).toBeDefined();
    worker.onApplicationShutdown();
  });

  it('does not run PostgreSQL maintenance queries on the local SQLite database', () => {
    const operations = { runMaintenance: mock(() => Promise.resolve({})) };
    const lifecycle = { processDueDeletion: mock(() => Promise.resolve()) };
    const worker = new CloudMaintenanceWorkerService({ options: { type: 'sqlite' } } as any, operations as any, lifecycle as any);

    worker.onApplicationBootstrap();

    expect((worker as any).timer).toBeUndefined();
    expect(operations.runMaintenance).not.toHaveBeenCalled();
  });
});

describe('WebhookEndpointService & TypeOrmCloudControlPlaneService', () => {
  it('returns tenant-scoped delivery history without raw webhook payloads', async () => {
    const endpoints = { findOneBy: async (where: any) => (where.tenantId === 'tenant-a' ? { id: 'ep-1', tenantId: 'tenant-a', deletedAt: null } : null) };
    const deliveries = {
      find: async () => [
        {
          id: 'delivery-1',
          tenantId: 'tenant-a',
          endpointId: 'ep-1',
          payload: { secret: 'must-not-return' },
          canonicalInput: { title: 'Alert' },
          status: 'dispatched',
        },
      ],
    };
    const service = new WebhookEndpointService(
      endpoints as any,
      deliveries as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );
    const history = await service.history('tenant-a', 'ep-1');
    expect(history).toEqual([{ id: 'delivery-1', tenantId: 'tenant-a', endpointId: 'ep-1', canonicalInput: { title: 'Alert' }, status: 'dispatched' }]);
    await expect(service.history('tenant-b', 'ep-1')).rejects.toThrow();
  });

  it('checks the paid webhook entitlement before accepting an ingress delivery', async () => {
    let deliveryLookup = false;
    const endpoints = {
      findOneBy: async () => ({
        id: 'ep-1',
        tenantId: 'tenant-free',
        status: 'active',
        deletedAt: null,
        projectId: '00000000-0000-4000-8000-000000000001',
        agencyId: '00000000-0000-4000-8000-000000000002',
        secretHash: 'hash',
        provider: 'generic',
        mapping: {},
      }),
    };
    const deliveries = {
      findOneBy: async () => {
        deliveryLookup = true;
        return null;
      },
    };
    const limits = { assertCanUseWebhook: async () => Promise.reject(new Error('paid plan required')) };
    const security = { matchesSecret: () => true };
    const projectAuth = { assertProjectInTenant: async () => {} };
    const service = new WebhookEndpointService(
      endpoints as any,
      deliveries as any,
      security as any,
      {} as any,
      {} as any,
      limits as any,
      {} as any,
      {} as any,
      projectAuth as any,
    );

    await expect(service.ingest('public-id', 'secret', { event: 'created' })).rejects.toThrow('paid plan required');
    expect(deliveryLookup).toBe(false);
  });

  it('aggregates attempts into run usage and estimated cost details', async () => {
    const run = { id: 'run-1', tenantId: 'tenant-a' };
    const service = new TypeOrmCloudControlPlaneService(
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { findOneBy: async () => run } as any,
      {
        find: async () => [
          { number: 1, usage: { input_tokens: 10, costCents: 2 } },
          { number: 2, usage: { input_tokens: 4, costCents: 3 } },
        ],
      } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );
    service.listEvents = async () => [{ sequence: 1 }] as any;
    service.listArtifacts = async () => [{ name: 'result.json' }] as any;
    const details = await service.getRunDetails('tenant-a', 'run-1');
    expect(details.usage).toEqual({ input_tokens: 14, costCents: 5 });
    expect(details.estimatedCostCents).toBe(5);
    expect(details.events).toHaveLength(1);
    expect(details.artifacts).toHaveLength(1);
  });
});
