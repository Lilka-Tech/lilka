/** Isolated live fixture. prepare writes a reviewed request; seed requires an existing
 * owned test project and never enqueues a run or changes trust/plan/role settings. */
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { createConfiguredSecretVault } from '@/server/api/shared/secrets/secret-vault.factory';
import { CloudArtifactEntity } from '@/server/apps/coding-agents/cloud/domain/entities/cloud-execution.entity';
import { CloudAuditEventEntity } from '@/server/apps/coding-agents/cloud/domain/entities/operations.entity';
import { CloudArtifactPublishingService } from '@/server/apps/coding-agents/cloud/domain/services/cloud-artifact-publishing.service';
import { CloudPublishedBundleStore } from '@/server/apps/coding-agents/cloud/outbound/cloud-published-bundle.store';
import { packHarnessDirectory, resolveRuntimeFromHarnessBundle, unpackHarnessBundle } from '@/server/shared/cloud/cloud-lilka-bundle';

function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}
function identity(name: string) {
  const value = required(name);
  if (!/^[a-f0-9-]{36}$/i.test(value)) throw new Error(`Invalid fixture identity ${name}`);
  return value;
}
const directory = resolve(process.env.CLOUD_FIXTURE_OUTPUT ?? '/tmp/lilka-cloud-live-fixture');
const mode = process.argv[2] ?? 'prepare';
await mkdir(directory, { recursive: true, mode: 0o700 });
const planFile = `${directory}/fixture-plan.json`;
if (mode === 'prepare') {
  const tenantId = identity('CLOUD_FIXTURE_TENANT_ID'),
    actorId = identity('CLOUD_FIXTURE_USER_ID'),
    projectId = identity('CLOUD_FIXTURE_PROJECT_ID');
  const provider = new URL(required('CLOUD_FIXTURE_MODEL_BASE_URL'));
  if (provider.protocol !== 'https:' || provider.username || provider.password || provider.pathname !== '/')
    throw new Error('Fixture model base URL must be a credential-free HTTPS origin');
  const ids = {
    agency: randomUUID(),
    agent: randomUUID(),
    entry: randomUUID(),
    final: randomUUID(),
    fail: randomUUID(),
    deployment: randomUUID(),
    revision: randomUUID(),
    secret: randomUUID(),
  };
  const marker = `LILKA_LIVE_FIXTURE_${Date.now()}`;
  const prompt = `Return ONLY JSON {"sendTasks":[{"instruction":"${marker}","targetStepId":"${ids.final}","label":"concluído"}]}. Do not call tools or use external data.`;
  const agent = {
    id: ids.agent,
    name: marker,
    description: 'Non-sensitive isolated execution fixture',
    systemPrompt: prompt,
  };
  const source = {
    kind: 'agency' as const,
    value: {
      id: ids.agency,
      name: marker,
      description: prompt,
      entryStepId: ids.entry,
      steps: [
        {
          id: ids.entry,
          name: 'Deterministic fixture',
          prompt,
          agent,
          stepKind: 'normal',
          allowedNextStepIds: [ids.final, ids.fail],
          maxAttempts: 1,
        },
        {
          id: ids.final,
          name: 'Done',
          prompt: 'Completed',
          agent,
          stepKind: 'final',
          allowedNextStepIds: [],
        },
        {
          id: ids.fail,
          name: 'Fail',
          prompt: 'Failed',
          agent,
          stepKind: 'fail',
          allowedNextStepIds: [],
        },
      ],
    },
  };
  const files = new Map([
    [
      'manifest.yaml',
      {
        schemaVersion: 1,
        resources: {
          agency: [{ id: ids.agency, path: 'agency.yaml' }],
          agent: [{ id: ids.agent, path: 'agent.yaml' }],
        },
      },
    ],
    ['agent.yaml', { ref: ids.agent, systemPrompt: prompt, toolPermissionRefs: [] }],
    [
      'agency.yaml',
      {
        ref: ids.agency,
        name: marker,
        description: prompt,
        entryStepRef: ids.entry,
        steps: source.value.steps.map((step) => ({
          ref: step.id,
          name: step.name,
          description: step.prompt,
          agentRef: ids.agent,
          stepKind: step.stepKind,
          maxRetries: 0,
          allowedNextStepRefs: step.allowedNextStepIds,
        })),
      },
    ],
  ]);
  const root = `${directory}/bundle`;
  await mkdir(root, { recursive: true, mode: 0o700 });
  for (const [path, value] of files) await writeFile(`${root}/${path}`, JSON.stringify(value), { mode: 0o600 });
  const bytes = await packHarnessDirectory(root);
  await writeFile(`${directory}/bundle.tar.gz`, bytes, { mode: 0o600 });
  resolveRuntimeFromHarnessBundle(await unpackHarnessBundle(bytes), {
    kind: 'agency',
    id: ids.agency,
  });
  const secretName = `FIXTURE_MODEL_${ids.secret.replaceAll('-', '_')}`.toUpperCase();
  const manifest = {
    schemaVersion: 2,
    runtime: { name: 'lilka', version: '1', entrypoint: 'agency.yaml' },
    target: { kind: 'agency', id: ids.agency },
    tools: [],
    secrets: [secretName],
    network: { allowHosts: [provider.hostname] },
    filesystem: { writable: false, maxBytes: 100000 },
    limits: { durationMs: 30000, memoryMiB: 128, cpuMillis: 500 },
  };
  const modelPolicy = {
    baseUrl: provider.origin,
    model: process.env.CLOUD_FIXTURE_MODEL_NAME ?? 'deterministic-qa',
    secretName,
  };
  const plan = {
    fixture: true,
    tenantId,
    actorId,
    projectId,
    ids,
    marker,
    secretName,
    modelPolicy,
    artifactRequest: {
      manifest,
      source,
      sourceVersion: marker,
      bundle: { encoding: 'base64', bytes: bytes.toString('base64') },
    },
    expectedProviderResponse: {
      choices: [
        {
          message: {
            content: JSON.stringify({
              sendTasks: [
                {
                  instruction: marker,
                  targetStepId: ids.final,
                  label: 'concluído',
                },
              ],
            }),
          },
        },
      ],
      usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 },
    },
  };
  await writeFile(planFile, JSON.stringify(plan, null, 2), { mode: 0o600 });
  console.log(
    JSON.stringify({
      prepared: true,
      planFile,
      tenantId,
      projectId,
      agencyId: ids.agency,
      expectedMarker: marker,
      bundleBytes: bytes.length,
      providerHost: provider.hostname,
    }),
  );
} else if (mode === 'seed') {
  const plan = JSON.parse(await readFile(planFile, 'utf8'));
  if (plan.fixture !== true) throw new Error('Not a fixture plan');
  const prior = await readFile(`${directory}/fixture-ready.json`, 'utf8')
    .then(JSON.parse)
    .catch(() => null);
  if (prior) {
    if (prior.deploymentId !== plan.ids.deployment || prior.tenantId !== plan.tenantId)
      throw new Error('Fixture output directory contains another seed; use a fresh directory');
    console.log(JSON.stringify({ ...prior, reused: true }));
    process.exit(0);
  }
  required('CLOUD_VAULT_PATH');
  required('CLOUD_VAULT_MASTER_KEY');
  const db = await new DataSource({
    type: 'postgres',
    url: required('DATABASE_URL'),
    ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : false,
    entities: [CloudArtifactEntity, CloudAuditEventEntity],
  }).initialize();
  try {
    const owned = await db.query('SELECT id FROM api_project WHERE id=$1 AND "tenantId"=$2 AND "ownerId"=$3', [plan.projectId, plan.tenantId, plan.actorId]);
    if (owned.length !== 1) throw new Error('Fixture project must already exist and belong to the supplied actor/tenant');
    const store = new CloudPublishedBundleStore(required('CLOUD_ARTIFACT_PATH'));
    const publishing = new CloudArtifactPublishingService(db.getRepository(CloudArtifactEntity), db.getRepository(CloudAuditEventEntity), store);
    const artifact = await publishing.publish(plan.tenantId, plan.actorId, {
      ...plan.artifactRequest,
      bundleBytes: Buffer.from(plan.artifactRequest.bundle.bytes, 'base64'),
    });
    if (artifact.status !== 'approved') throw new Error('Fixture artifact was not approved by the production validator');
    const vault = createConfiguredSecretVault();
    const vaultRef = await vault.put(
      plan.tenantId,
      plan.ids.secret,
      1,
      process.env.CLOUD_FIXTURE_MODEL_SECRET ?? 'synthetic-fixture-credential-no-production-access',
    );
    const insert = async (sql: string, params: unknown[]) => db.query(sql, params);
    await insert(
      'INSERT INTO cloud_secret_metadata(id,"tenantId",name,"vaultRef",version,status) VALUES($1,$2,$3,$4,1,\'active\') ON CONFLICT(id) DO NOTHING',
      [plan.ids.secret, plan.tenantId, plan.secretName, vaultRef],
    );
    await insert('INSERT INTO cloud_deployment(id,"tenantId",name,status,"activeRevisionId") VALUES($1,$2,$3,\'active\',NULL) ON CONFLICT(id) DO NOTHING', [
      plan.ids.deployment,
      plan.tenantId,
      plan.marker,
    ]);
    await insert(
      'INSERT INTO cloud_deployment_revision(id,"deploymentId","tenantId",revision,"artifactDigest","targetKind",policy,bindings) VALUES($1,$2,$3,1,$4,\'agency\',$5,$6) ON CONFLICT(id) DO NOTHING',
      [
        plan.ids.revision,
        plan.ids.deployment,
        plan.tenantId,
        artifact.digest,
        JSON.stringify({
          model: plan.modelPolicy,
          limits: { durationMs: 30000, memoryMiB: 128, cpuMillis: 500 },
        }),
        JSON.stringify({ [plan.secretName]: plan.ids.secret }),
      ],
    );
    await insert('UPDATE cloud_deployment SET "activeRevisionId"=$1 WHERE id=$2 AND "tenantId"=$3', [plan.ids.revision, plan.ids.deployment, plan.tenantId]);
    const ready = {
      tenantId: plan.tenantId,
      projectId: plan.projectId,
      agencyId: plan.ids.agency,
      deploymentId: plan.ids.deployment,
      revisionId: plan.ids.revision,
      artifactDigest: artifact.digest,
      expectedMarker: plan.marker,
      providerHost: new URL(plan.modelPolicy.baseUrl).hostname,
      runEnqueued: false,
      trustEnvironment: {
        RUNNER_TRUSTED_TENANT_IDS: plan.tenantId,
        RUNNER_TRUSTED_ARTIFACT_DIGESTS: artifact.digest,
        CLOUD_MULTI_TENANT_EXECUTION_ENABLED: 'false',
      },
    };
    await writeFile(`${directory}/fixture-ready.json`, JSON.stringify(ready, null, 2), { mode: 0o600 });
    console.log(JSON.stringify(ready));
  } finally {
    await db.destroy();
  }
} else throw new Error('Use prepare or seed');
