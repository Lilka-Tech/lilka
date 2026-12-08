import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import IORedis from 'ioredis';
import { SignJWT } from 'jose';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { EncryptedFileVault } from '@/server/api/shared/secrets/secret-vault.service';
import { CloudAppPublicationService } from '@/server/apps/coding-agents/cloud/domain/services/cloud-app-publication.service';
import { CloudProjectFileStore } from '@/server/apps/coding-agents/cloud/outbound/cloud-project-file.store';
import { CloudPublishedBundleStore } from '@/server/apps/coding-agents/cloud/outbound/cloud-published-bundle.store';
import { LocalCloudArtifactStore } from '@/server/apps/coding-agents/cloud/outbound/local-cloud-artifact.store';
import { TypeOrmCloudAppRevisionRepository } from '@/server/apps/coding-agents/cloud/outbound/typeorm-cloud-app-revision.repository';
import { TypeOrmRunnerJobRepository } from '@/server/apps/coding-agents/runner/outbound/typeorm-runner-job.repository';
import { packHarnessDirectory } from '@/server/shared/cloud/cloud-lilka-bundle';

const docker = ['docker', ...(process.env.DOCKER_CONTEXT ? ['--context', process.env.DOCKER_CONTEXT] : [])];
const containers: string[] = [];
const runners: ReturnType<typeof Bun.spawn>[] = [];
const clients: Client[] = [];
let appDatabase: DataSource | undefined;
const root = await realpath(await mkdtemp(join(tmpdir(), 'lilka-dedicated-runner-')));

function command(args: string[], stdin?: string) {
  const proc = Bun.spawnSync(args, { stdin: stdin === undefined ? undefined : Buffer.from(stdin) });
  if (proc.exitCode !== 0) throw new Error(proc.stderr.toString() || `Command failed: ${args[0]}`);
  return proc.stdout.toString().trim();
}

function start(image: string, port: number, extra: string[] = []) {
  const id = command([...docker, 'run', '--rm', '--pull', 'never', '-d', '-p', `127.0.0.1::${port}`, ...extra, image]);
  containers.push(id);
  return command([...docker, 'port', id, `${port}/tcp`]);
}

async function connect(url: string) {
  const db = new Client({ connectionString: url, connectionTimeoutMillis: 1000 });
  await db.connect();
  clients.push(db);
  return db;
}

async function eventually<T>(operation: () => Promise<T | undefined>) {
  for (let attempt = 0; attempt < 80; attempt++) {
    const result = await operation();
    if (result !== undefined) return result;
    await Bun.sleep(250);
  }
  throw new Error('Fixture did not reach the expected state within 20 seconds');
}

try {
  const pg = start('postgres:15', 5432, ['-e', 'POSTGRES_PASSWORD=local-fixture']);
  const pgUrl = `postgres://postgres:local-fixture@${pg}/postgres`;
  const api = await eventually(async () => connect(pgUrl).catch(() => undefined));
  const migration = Bun.spawnSync(['bun', 'src/server/api/migrate.ts'], {
    env: { ...process.env, NODE_ENV: 'PRD', DATABASE_SSL: 'false', DATABASE_URL: pgUrl },
  });
  assert.equal(migration.exitCode, 0, migration.stderr.toString());
  for (const file of ['runner-role', 'runner-tenant-isolation']) {
    await api.query(await readFile(`src/server/apps/coding-agents/runner/${file}.sql`, 'utf8'));
  }
  assert.equal(process.platform, 'darwin', 'The smoke uses macOS process sandbox profiles');
  const redisByTenant = { a: start('redis:7-alpine', 6379), b: start('redis:7-alpine', 6379) };
  const modelPreload = join(root, 'fixture-provider.ts');
  await writeFile(
    modelPreload,
    `
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      if (String(url) !== 'https://192.0.2.1/v1/chat/completions') return originalFetch(url, init);
      const headers = new Headers(init?.headers);
      const label = process.env.FIXTURE_LABEL;
      if (headers.get('authorization') !== 'Bearer fixture-' + label) return new Response(null, { status: 401 });
      const prompt = JSON.parse(init.body).messages[1].content;
      if (prompt.includes('app-failure-' + label)) return Response.json({
        choices: [{ message: { content: JSON.stringify({ toolCalls: [{ name: 'unsupported', input: {} }] }) } }],
        usage: { prompt_tokens: 3, completion_tokens: 2 },
      });
      const marker = prompt.includes('app-run-' + label) ? 'app-run-' + label : 'result-' + label;
      if (marker.startsWith('app-run') && !prompt.includes('mode-' + label)) return new Response(null, { status: 422 });
      return Response.json({
        choices: [{ message: { content: JSON.stringify({ sendTasks: [{
          targetStepId: process.env.FIXTURE_FINAL_STEP, instruction: marker, label: 'concluído',
        }] }) } }],
        usage: { prompt_tokens: 11, completion_tokens: 7 },
      });
    };
  `,
  );
  const partitions = await Promise.all(
    ['a', 'b'].map(async (label) => {
      const tenant = randomUUID();
      const role = `fixture_runner_${label}`;
      const run = randomUUID();
      const deployment = randomUUID();
      const revision = randomUUID();
      const agency = randomUUID();
      const step = randomUUID();
      const finalStep = randomUUID();
      const agent = randomUUID();
      const project = randomUUID();
      const secret = randomUUID();
      const digest = 'sha256:' + randomBytes(32).toString('hex');
      const key = randomBytes(32);
      const path = join(root, label);
      const bundle = join(path, 'bundle');
      const artifacts = join(path, 'artifacts');
      const vaultPath = join(path, 'vault');
      await mkdir(bundle, { recursive: true });
      await writeFile(
        join(bundle, 'manifest.yaml'),
        JSON.stringify({
          schemaVersion: 1,
          resources: { agency: [{ id: agency, path: 'agency.yaml' }], agent: [{ id: agent, path: 'agent.yaml' }] },
        }),
      );
      await writeFile(join(bundle, 'agent.yaml'), JSON.stringify({ ref: agent, systemPrompt: 'Fixture', toolPermissionRefs: [] }));
      await writeFile(
        join(bundle, 'agency.yaml'),
        JSON.stringify({
          ref: agency,
          name: 'Fixture',
          entryStepRef: step,
          steps: [
            { ref: step, name: 'Model', description: 'Fixture', agentRef: agent, stepKind: 'normal', allowedNextStepRefs: [finalStep] },
            { ref: finalStep, name: 'Done', description: 'Fixture', agentRef: agent, stepKind: 'final', allowedNextStepRefs: [] },
          ],
        }),
      );
      const bundles = new CloudPublishedBundleStore(artifacts);
      const ref = await bundles.put(tenant, await packHarnessDirectory(bundle));
      const vault = new EncryptedFileVault(vaultPath, key);
      const vaultRef = await vault.put(tenant, secret, 1, 'fixture-' + label);
      const manifest = { target: { kind: 'agency', id: agency }, secrets: ['FIXTURE_KEY'], network: { allowHosts: ['192.0.2.1'] }, tools: [] };
      const policy = { model: { baseUrl: 'https://192.0.2.1', model: 'unused-terminal-step', secretName: 'FIXTURE_KEY' } };
      await api.query(`CREATE ROLE ${role} LOGIN PASSWORD 'local-fixture' IN ROLE lilka_runner`);
      await api.query("INSERT INTO api_tenant(id,slug,name,type) VALUES ($1,$2,$2,'organization')", [tenant, label]);
      await api.query('INSERT INTO lilka_runner_security.identity VALUES ($1,$2)', [role, tenant]);
      await api.query(
        `INSERT INTO cloud_artifact(digest,"publisherId",manifest,snapshot,"validationReport",status)
                       VALUES ($1,$2,$3,$4,'{}','approved')`,
        [digest, tenant, manifest, { bundle: ref }],
      );
      await api.query(`INSERT INTO cloud_secret_metadata(id,"tenantId",name,"vaultRef",version,status) VALUES ($1,$2,'FIXTURE_KEY',$3,1,'active')`, [
        secret,
        tenant,
        vaultRef,
      ]);
      await api.query(`INSERT INTO cloud_deployment(id,"tenantId",name,status) VALUES ($1,$2,$3,'active')`, [deployment, tenant, label]);
      await api.query(
        `INSERT INTO cloud_deployment_revision(id,"deploymentId","tenantId",revision,"artifactDigest","targetKind",policy,bindings)
                       VALUES ($1,$2,$3,1,$4,'agency',$5,$6)`,
        [revision, deployment, tenant, digest, policy, { FIXTURE_KEY: secret }],
      );
      await api.query(`UPDATE cloud_deployment SET "activeRevisionId"=$1 WHERE id=$2`, [revision, deployment]);
      await api.query(
        `INSERT INTO cloud_run(id,"tenantId","deploymentId","deploymentRevisionId","artifactDigest","idempotencyKey",trigger,"inputRef")
                       VALUES ($1,$2,$3,$4,$5,$1::uuid::text,$6,'inline:fixture')`,
        [run, tenant, deployment, revision, digest, { payload: 'result-' + label }],
      );
      await api.query(`INSERT INTO cloud_task("tenantId","projectId","agencyId","cloudRunId",trigger) VALUES ($1,$2,$3,$4,'{}')`, [
        tenant,
        project,
        agency,
        run,
      ]);
      await api.query(`INSERT INTO cloud_run_outbox("tenantId","runId","schemaVersion","availableAt") VALUES ($1,$2,1,now())`, [tenant, run]);
      const dbUrl = `postgres://${role}:local-fixture@${pg}/postgres`;
      const db = await connect(dbUrl);
      const peer = label === 'a' ? 'b' : 'a';
      const redis = redisByTenant[label as 'a' | 'b'];
      const peerPort = redisByTenant[peer].split(':').at(-1);
      const profile = `(version 1)(allow default)
        (deny file-read* file-write* (subpath ${JSON.stringify(join(root, peer))}))
        (deny network-outbound (remote ip "localhost:${peerPort}"))`;
      const sandbox = ['sandbox-exec', '-p', profile];
      const runner = Bun.spawn([...sandbox, 'bun', '--preload', modelPreload, 'src/server/apps/coding-agents/worker.ts'], {
        stdout: 'inherit',
        stderr: 'inherit',
        env: {
          ...process.env,
          NODE_ENV: 'PRD',
          DATABASE_SSL: 'false',
          RUNNER_HOST: '127.0.0.1',
          RUNNER_PORT: '0',
          RUNNER_ID: role,
          FIXTURE_LABEL: label,
          FIXTURE_FINAL_STEP: finalStep,
          RUNNER_TENANT_ID: tenant,
          RUNNER_TRUSTED_TENANT_IDS: tenant,
          RUNNER_TRUSTED_ARTIFACT_DIGESTS: digest,
          CLOUD_MULTI_TENANT_EXECUTION_ENABLED: 'false',
          RUNNER_DATABASE_URL: dbUrl,
          REDIS_URL: `redis://${redis}`,
          CLOUD_VAULT_PATH: vaultPath,
          CLOUD_VAULT_MASTER_KEY: key.toString('base64'),
          CLOUD_ARTIFACT_PATH: artifacts,
          CLOUD_ARTIFACT_SIGNING_KEY: key.toString('base64'),
        },
      });
      runners.push(runner);
      return {
        label,
        tenant,
        run,
        role,
        revision,
        secret,
        db,
        dbUrl,
        bundles,
        ref,
        vault,
        vaultRef,
        sandbox,
        redis,
        path,
        store: new LocalCloudArtifactStore(artifacts, key),
      };
    }),
  );
  appDatabase = await new DataSource({ type: 'postgres', url: pgUrl }).initialize();
  const files = new CloudProjectFileStore(root);
  const appRevisions = new TypeOrmCloudAppRevisionRepository(appDatabase, files);
  const planId = randomUUID();
  await api.query(`INSERT INTO billing_plan(id,code,version,name,capabilities,limits) VALUES ($1,'plus',1,'Fixture Plus',$2,$3)`, [
    planId,
    JSON.stringify(['cloud_runs']),
    JSON.stringify({ webhookEndpoints: 0, monthlyTriggers: 0, concurrentRuns: 4, monthlyComputeMs: 1000000, monthlyBudgetCents: 10000 }),
  ]);
  const appSeeds = new Map<string, { actor: string; project: string; approver: string }>();
  for (const fixture of partitions) {
    const actor = randomUUID();
    const project = randomUUID();
    await api.query(`INSERT INTO marketplace_user_entity(id,"auth0Id","displayName",email) VALUES ($1,$2,$2,$3)`, [
      actor,
      fixture.label,
      fixture.label + '@fixture.invalid',
    ]);
    await api.query(`INSERT INTO api_project(id,"tenantId",name,"ownerId",snapshot) VALUES ($1,$2,$3,$4,'{}')`, [
      project,
      fixture.tenant,
      fixture.label,
      actor,
    ]);
    await api.query(`INSERT INTO api_tenant_member("tenantId","userId",role) VALUES ($1,$2,'owner')`, [fixture.tenant, actor]);
    await api.query(`INSERT INTO api_project_member("projectId","userId",role) VALUES ($1,$2,'manager')`, [project, actor]);
    const approver = randomUUID();
    const approverIdentity = fixture.label + '-approver';
    await api.query(`INSERT INTO marketplace_user_entity(id,"auth0Id","displayName",email) VALUES ($1,$2,$2,$3)`, [
      approver,
      approverIdentity,
      approverIdentity + '@fixture.invalid',
    ]);
    await api.query(`INSERT INTO api_tenant_member("tenantId","userId",role) VALUES ($1,$2,'member')`, [fixture.tenant, approver]);
    await api.query(`INSERT INTO billing_subscription("tenantId","planId",status,"effectiveAt") VALUES ($1,$2,'active',now())`, [fixture.tenant, planId]);
    appSeeds.set(fixture.tenant, { actor, project, approver });
  }
  const apps = new CloudAppPublicationService(appRevisions, {
    async require(actor, project, permission, tenant) {
      assert.equal(actor, appSeeds.get(tenant)?.actor);
      assert.equal(project, appSeeds.get(tenant)?.project);
      assert.equal(permission, 'project:manage');
    },
  });
  const reserved = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response() });
  const apiPort = reserved.port;
  await reserved.stop(true);
  const jwtKey = randomBytes(32).toString('hex');
  const apiProcess = Bun.spawn(['bun', 'src/server/apps/coding-agents/main.ts'], {
    stdout: 'inherit',
    stderr: 'inherit',
    env: {
      ...process.env,
      NODE_ENV: 'PRD',
      CODING_AGENTS_PORT: String(apiPort),
      GOOGLE_CLIENT_ID: 'fixture.apps.googleusercontent.com',
      API_JWT_SECRET: jwtKey,
      API_DEV_AUTH: 'false',
      DATABASE_URL: pgUrl,
      CODING_AGENTS_DATABASE_URL: pgUrl,
      DATABASE_SSL: 'false',
      DATABASE_MIGRATE_ON_START: 'false',
      CLOUD_PROJECT_FILE_PATH: root,
      CLOUD_TENANT_REDIS_URLS: JSON.stringify(Object.fromEntries(partitions.map((p) => [p.tenant, 'redis://' + p.redis]))),
      CLOUD_BACKGROUND_JOBS_ENABLED: 'false',
    },
  });
  runners.push(apiProcess);
  const base = `http://127.0.0.1:${apiPort}`;
  await eventually(async () => ((await fetch(base).catch(() => undefined)) ? true : undefined));
  const rpc = async (identity: string, tenant: string, procedure: string, input: unknown) => {
    const jwt = await new SignJWT({ typ: 'access', name: identity, email: identity + '@fixture.invalid' })
      .setSubject(identity)
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer('lilka-api')
      .setAudience('lilka-client')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(Buffer.from(jwtKey));
    const isQuery = ['audit', 'runStatus', 'usage', 'module', 'revision'].includes(procedure);
    const query = isQuery ? '?input=' + encodeURIComponent(JSON.stringify(input)) : '';
    const response = await fetch(`${base}/trpc/cloudApps.${procedure}${query}`, {
      method: isQuery ? 'GET' : 'POST',
      headers: { authorization: 'Bearer ' + jwt, 'x-lilka-tenant-id': tenant, 'content-type': 'application/json' },
      body: isQuery ? undefined : JSON.stringify(input),
    });
    return {
      status: response.status,
      body: (await response.json()) as { result?: { data: { id: string; digest?: string; runId?: string } }; error?: unknown },
    };
  };
  let sharedModule: { id: string; digest?: string } | undefined;
  const moduleRevisions: Array<{
    label: string;
    tenant: string;
    appId: string;
    revisionId: string;
    composition: Parameters<CloudAppPublicationService['publish']>[2];
  }> = [];
  for (const own of partitions) {
    const peer = partitions.find((p) => p.tenant !== own.tenant)!;
    const row = await eventually(async () => {
      const {
        rows: [row],
      } = await api.query(
        `SELECT r.status,r.outcome,a."leaseOwner",o."publishedAt"
         FROM cloud_run r JOIN cloud_run_outbox o ON o."runId"=r.id
         LEFT JOIN cloud_run_attempt a ON a."runId"=r.id WHERE r.id=$1`,
        [own.run],
      );
      return ['succeeded', 'failed', 'timed_out'].includes(row?.status) ? row : undefined;
    });
    assert.equal(row.status, 'succeeded', JSON.stringify(row.outcome));
    assert.equal(row.leaseOwner, own.role);
    assert.ok(row.publishedAt, 'Runner must recover the outbox without a Redis notification');
    assert.equal((await own.db.query('SELECT id FROM cloud_run WHERE id=$1', [peer.run])).rowCount, 0);
    assert.equal((await own.db.query("UPDATE cloud_run SET status='failed' WHERE id=$1", [peer.run])).rowCount, 0);
    assert.equal((await own.db.query('SELECT id FROM cloud_run_outbox WHERE "runId"=$1', [peer.run])).rowCount, 0);
    for (const table of ['cloud_run_attempt', 'cloud_run_event', 'cloud_run_artifact', 'cloud_harness_session', 'billing_usage_event']) {
      assert.equal((await own.db.query(`SELECT id FROM ${table} WHERE "runId"=$1`, [peer.run])).rowCount, 0, table);
    }
    await assert.rejects(
      own.db.query(
        `INSERT INTO cloud_run_artifact ("runId","tenantId",name,"objectKey",checksum,size,"mimeType",status)
         VALUES ($1,$2,'cross-tenant',$3,'invalid',0,'text/plain','ready')`,
        [peer.run, own.tenant, own.tenant + '/forbidden'],
      ),
      { code: '42501' },
    );
    await assert.rejects(own.bundles.read(peer.ref, peer.tenant));
    await assert.rejects(own.vault.get(peer.vaultRef));
    const [ownHost, ownPort] = own.redis.split(':');
    const [peerHost, peerPort] = peer.redis.split(':');
    assert.equal(Bun.spawnSync([...own.sandbox, '/usr/bin/nc', '-G', '1', '-z', ownHost, ownPort]).exitCode, 0);
    const blockedRedis = Bun.spawnSync([...own.sandbox, '/usr/bin/nc', '-G', '1', '-vz', peerHost, peerPort]);
    assert.notEqual(blockedRedis.exitCode, 0);
    assert.match(blockedRedis.stderr.toString(), /operation not permitted/i);
    for (const directory of ['vault', 'artifacts']) {
      const blockedFile = Bun.spawnSync([...own.sandbox, '/bin/ls', join(peer.path, directory)]);
      assert.notEqual(blockedFile.exitCode, 0);
      assert.match(blockedFile.stderr.toString(), /operation not permitted/i);
    }
    const {
      rows: [artifact],
    } = await own.db.query('SELECT "objectKey" FROM cloud_run_artifact WHERE "runId"=$1', [own.run]);
    const result = await own.store.download(own.store.sign(artifact.objectKey, own.tenant), own.tenant);
    assert.equal(JSON.parse(Buffer.from(result).toString()).output, 'result-' + own.label);
    console.log(`Tenant ${own.label}: completed via outbox; own output verified; peer DB, Redis, vault and artifact paths inaccessible`);

    const { actor, project } = appSeeds.get(own.tenant)!;
    const created = await rpc(own.label, own.tenant, 'create', { projectId: project, name: 'App ' + own.label });
    assert.equal(created.status, 200, JSON.stringify(created.body));
    const appId = created.body.result!.data.id;
    const source = await files.put(own.tenant, project, Buffer.from('app-' + own.label));
    await api.query(
      `INSERT INTO cloud_project_file("tenantId","projectId",path,"objectKey",checksum,size)
       VALUES ($1,$2,'app.ts',$3,$4,$5)`,
      [own.tenant, project, source.objectKey, source.checksum, source.size],
    );
    if (!sharedModule) {
      const module = await rpc(own.label, own.tenant, 'publishModule', {
        projectId: project,
        name: 'SharedModule',
        files: [{ path: 'app.ts', checksum: source.checksum }],
        parameters: { mode: 'string' },
      });
      assert.equal(module.status, 200, JSON.stringify(module.body));
      sharedModule = module.body.result!.data;
    }
    const composition = {
      appId,
      files: [{ path: 'app.ts', checksum: source.checksum }],
      agencies: [{ name: 'default', deploymentRevisionId: own.revision }],
      modules: [{ name: 'shared', versionId: sharedModule.id, configuration: { mode: 'mode-' + own.label } }],
      secrets: [{ name: 'FIXTURE_KEY', secretId: own.secret }],
    };
    if (own.label === 'b') {
      const denied = await rpc(own.label, own.tenant, 'publish', composition);
      assert.equal(denied.status, 400);
      const grant = await rpc(peer.label, peer.tenant, 'shareModule', { versionId: sharedModule.id, recipientTenantId: own.tenant });
      assert.equal(grant.status, 200, JSON.stringify(grant.body));
    }
    const invalidConfig = await rpc(own.label, own.tenant, 'publish', {
      ...composition,
      modules: [{ ...composition.modules[0], configuration: { mode: false } }],
    });
    assert.equal(invalidConfig.status, 400);
    const apiPublications = await Promise.all([rpc(own.label, own.tenant, 'publish', composition), rpc(own.label, own.tenant, 'publish', composition)]);
    for (const response of apiPublications) assert.equal(response.status, 200, JSON.stringify(response.body));
    const [published, duplicate] = apiPublications.map((response) => response.body.result!.data);
    assert.deepEqual(duplicate, published);
    const crossTenant = await rpc(peer.label, peer.tenant, 'publish', composition);
    assert.equal(crossTenant.status, 404, JSON.stringify(crossTenant.body));
    await assert.rejects(apps.publish(peer.tenant, appSeeds.get(peer.tenant)!.actor, composition), /Cloud app not found/);
    await assert.rejects(
      apps.publish(own.tenant, actor, {
        ...composition,
        agencies: [{ name: 'default', deploymentRevisionId: peer.revision }],
      }),
      /Agency revision is unavailable/,
    );
    await assert.rejects(
      apps.publish(own.tenant, actor, {
        ...composition,
        secrets: [{ name: 'FIXTURE_KEY', secretId: peer.secret }],
      }),
      /Secret reference is unavailable/,
    );
    const {
      rows: [{ manifest }],
    } = await api.query('SELECT manifest FROM cloud_app_revision WHERE id=$1', [published.id]);
    await files.delete(source.objectKey, own.tenant);
    assert.equal(Buffer.from(await files.read(manifest.files[0], own.tenant)).toString(), 'app-' + own.label);
    const replay = await rpc(own.label, own.tenant, 'publish', composition);
    assert.equal(replay.status, 200, JSON.stringify(replay.body));
    assert.deepEqual(replay.body.result!.data, published);
    const changedSource = await files.put(own.tenant, project, Buffer.from('app-v2-' + own.label));
    await api.query('UPDATE cloud_project_file SET "objectKey"=$1,checksum=$2,size=$3 WHERE "projectId"=$4', [
      changedSource.objectKey,
      changedSource.checksum,
      changedSource.size,
      project,
    ]);
    const changed = await apps.publish(own.tenant, actor, {
      ...composition,
      files: [{ path: 'app.ts', checksum: changedSource.checksum }],
      modules: [{ ...composition.modules[0], configuration: { mode: 'updated-' + own.label } }],
    });
    assert.notEqual(changed.id, published.id);
    assert.notEqual(changed.digest, published.digest);
    console.log(`Tenant ${own.label}: app revision publication idempotent, files pinned and foreign references rejected`);

    const release = { appId, revisionId: published.id };
    const request = { ...release, agencyName: 'default', idempotencyKey: 'fixture-app-run', payload: 'app-run-' + own.label };
    const expectStatus = async (status: number, procedure: string, input: unknown, identity = own.label, tenant = own.tenant) => {
      const result = await rpc(identity, tenant, procedure, input);
      assert.equal(result.status, status, JSON.stringify(result.body));
      return result.body.result?.data;
    };
    await expectStatus(409, 'run', request);
    await expectStatus(409, 'activate', release);
    await expectStatus(403, 'approve', release);
    await expectStatus(200, 'setApprovalPolicy', { appId, approverIds: [appSeeds.get(own.tenant)!.approver] });
    await expectStatus(403, 'approve', release);
    await expectStatus(200, 'approve', release, own.label + '-approver');
    await expectStatus(409, 'activate', { appId, revisionId: changed.id });
    await expectStatus(200, 'activate', release);
    const activeRevision = await expectStatus(200, 'revision', { appId, path: 'app.ts' });
    assert.equal(activeRevision?.id, published.id);
    assert.equal(activeRevision?.digest, published.digest);
    assert.equal(Buffer.from((activeRevision as unknown as { contents: string }).contents, 'base64').toString(), 'app-' + own.label);
    await expectStatus(404, 'revision', { appId }, peer.label, peer.tenant);
    const module = await expectStatus(200, 'module', { ...release, name: 'shared', path: 'app.ts' });
    assert.equal((module as unknown as { versionId: string }).versionId, sharedModule.id);
    assert.deepEqual((module as unknown as { configuration: unknown }).configuration, { mode: 'mode-' + own.label });
    assert.equal(Buffer.from((module as unknown as { contents: string }).contents, 'base64').toString(), 'app-a');
    await expectStatus(404, 'module', { ...release, name: 'shared' }, peer.label, peer.tenant);
    await expectStatus(409, 'run', { ...request, revisionId: changed.id });
    await expectStatus(404, 'run', request, peer.label, peer.tenant);
    const execution = await expectStatus(200, 'run', request);
    assert.ok(execution?.runId);
    const replayExecution = await expectStatus(200, 'run', request);
    assert.equal(replayExecution?.runId, execution.runId);
    await expectStatus(409, 'run', { ...request, payload: 'different' });
    const completed = await eventually(async () => {
      const {
        rows: [row],
      } = await api.query(
        `SELECT r.status,r.outcome,a.id AS "attemptId",a."leaseOwner",ar."appId",ar."revisionId" FROM cloud_app_run ar
         JOIN cloud_run r ON r.id=ar."runId" LEFT JOIN cloud_run_attempt a ON a."runId"=r.id
         WHERE ar."runId"=$1`,
        [execution.runId],
      );
      return ['succeeded', 'failed', 'timed_out'].includes(row?.status) ? row : undefined;
    });
    assert.equal(completed.status, 'succeeded', JSON.stringify(completed.outcome));
    assert.equal(completed.outcome.output, request.payload);
    assert.equal(completed.leaseOwner, own.role);
    assert.equal(completed.appId, appId);
    assert.equal(completed.revisionId, published.id);
    const status = await expectStatus(200, 'runStatus', { appId, runId: execution.runId });
    assert.deepEqual(status, { runId: execution.runId, revisionId: published.id, status: 'succeeded', outcome: completed.outcome });
    await expectStatus(404, 'runStatus', { appId, runId: execution.runId }, peer.label, peer.tenant);
    assert.equal((await peer.db.query('SELECT id FROM cloud_run WHERE id=$1', [execution.runId])).rowCount, 0);
    const ownQueue = new IORedis('redis://' + own.redis);
    const peerQueue = new IORedis('redis://' + peer.redis);
    try {
      const eventsKey = 'bull:lilka-cloud-runs:events';
      await eventually(async () => {
        const events = await ownQueue.xrange(eventsKey, '-', '+');
        return events.some(([, fields]) => fields[1] === 'completed' && fields.includes(execution.runId!)) ? true : undefined;
      });
      const peerEvents = await peerQueue.xrange(eventsKey, '-', '+');
      assert.ok(!peerEvents.some(([, fields]) => fields.includes(execution.runId!)));
    } finally {
      ownQueue.disconnect();
      peerQueue.disconnect();
    }

    console.log(`Tenant ${own.label}: approved app revision ran with Studio offline; inactive and foreign requests denied`);
    const period = { appId, from: new Date(Date.now() - 3_600_000).toISOString(), to: new Date(Date.now() + 3_600_000).toISOString() };
    assert.deepEqual(await expectStatus(200, 'usage', period), { inputTokens: '11', outputTokens: '7' });
    const ownData = await new DataSource({ type: 'postgres', url: own.dbUrl }).initialize();
    try {
      const jobs = new TypeOrmRunnerJobRepository(ownData, null as never, null as never);
      await jobs.recordModelUsage(execution.runId, completed.attemptId, own.role, 1, { prompt_tokens: 11, completion_tokens: 7 });
    } finally {
      await ownData.destroy();
    }
    assert.deepEqual(await expectStatus(200, 'usage', period), { inputTokens: '11', outputTokens: '7' });
    assert.deepEqual(
      await expectStatus(200, 'usage', {
        ...period,
        from: '2000-01-01T00:00:00.000Z',
        to: '2000-01-02T00:00:00.000Z',
      }),
      { inputTokens: '0', outputTokens: '0' },
    );
    await expectStatus(404, 'usage', period, peer.label, peer.tenant);
    const failed = await expectStatus(200, 'run', { ...request, idempotencyKey: 'failure', payload: 'app-failure-' + own.label });
    const failedId = failed!.runId;
    await eventually(async () => {
      const {
        rows: [row],
      } = await api.query('SELECT status FROM cloud_run WHERE id=$1', [failedId]);
      if (row?.status === 'succeeded') throw new Error('Failure fixture unexpectedly succeeded');
      return row?.status === 'failed' ? true : undefined;
    });
    assert.deepEqual(await expectStatus(200, 'usage', period), { inputTokens: '14', outputTokens: '9' });
    console.log(`Tenant ${own.label}: exact token totals across success and failure; duplicate ignored; period and tenant enforced`);

    const audit = await expectStatus(200, 'audit', { appId, revisionId: published.id });
    const entries = audit as unknown as Array<{ action: string; actorId: string; revisionId: string; runId: string | null; occurredAt: string }>;
    const approval = entries.find((entry) => entry.action === 'cloud_app.revision_approved');
    assert.equal(approval?.actorId, appSeeds.get(own.tenant)!.approver);
    assert.ok(Number.isFinite(Date.parse(approval!.occurredAt)));
    assert.ok(entries.some((entry) => entry.action === 'cloud_app.run_queued' && entry.runId === execution.runId && entry.actorId === actor));
    assert.ok(entries.some((entry) => entry.action === 'cloud_run.succeeded' && entry.runId === execution.runId && entry.actorId === own.role));
    assert.ok(entries.every((entry) => entry.revisionId === published.id));
    await expectStatus(404, 'audit', { appId }, peer.label, peer.tenant);
    console.log(`Tenant ${own.label}: audit identifies approver, operator, Runner and revision; foreign access denied`);
    const nextRelease = { appId, revisionId: changed.id };
    await expectStatus(200, 'approve', nextRelease, own.label + '-approver');
    await expectStatus(200, 'setApprovalPolicy', { appId, approverIds: [actor] });
    await expectStatus(409, 'activate', nextRelease);
    await expectStatus(403, 'approve', nextRelease, own.label + '-approver');
    await expectStatus(200, 'approve', nextRelease);
    await expectStatus(200, 'activate', nextRelease);
    const updated = await expectStatus(200, 'module', { ...nextRelease, name: 'shared' });
    assert.deepEqual((updated as unknown as { configuration: unknown }).configuration, { mode: 'updated-' + own.label });
    await expectStatus(409, 'run', { ...request, idempotencyKey: 'retired-revision' });
    console.log(`Tenant ${own.label}: policy replacement invalidated old approval and retired revision cannot start new runs`);
    moduleRevisions.push({
      label: own.label,
      tenant: own.tenant,
      appId,
      revisionId: changed.id,
      composition: {
        ...composition,
        files: [{ path: 'app.ts', checksum: changedSource.checksum }],
        modules: [{ ...composition.modules[0], configuration: { mode: 'updated-' + own.label } }],
      },
    });
  }
  const [first, second] = moduleRevisions;
  const changedConfig = {
    ...first.composition,
    modules: [{ ...first.composition.modules[0], configuration: { mode: 'latest-a' } }],
  };
  const latest = await rpc(first.label, first.tenant, 'publish', changedConfig);
  assert.equal(latest.status, 200, JSON.stringify(latest.body));
  const revision = { appId: first.appId, revisionId: latest.body.result!.data.id };
  assert.equal((await rpc(first.label, first.tenant, 'approve', revision)).status, 200);
  assert.equal((await rpc(first.label, first.tenant, 'activate', revision)).status, 200);
  const firstModule = await rpc(first.label, first.tenant, 'module', { ...revision, name: 'shared' });
  const secondModule = await rpc(second.label, second.tenant, 'module', { appId: second.appId, revisionId: second.revisionId, name: 'shared' });
  assert.equal(firstModule.status, 200);
  assert.equal(secondModule.status, 200);
  const ownModule = firstModule.body.result!.data as unknown as { configuration: unknown; versionId: string };
  const otherModule = secondModule.body.result!.data as unknown as { configuration: unknown; versionId: string };
  assert.equal(ownModule.versionId, otherModule.versionId);
  assert.deepEqual(ownModule.configuration, { mode: 'latest-a' });
  assert.deepEqual(otherModule.configuration, { mode: 'updated-b' });
  console.log('Shared module: configuration-only change produced a new app revision and left the other app unchanged');
} finally {
  for (const runner of runners) runner.kill();
  await Promise.allSettled(runners.map((runner) => runner.exited));
  await Promise.allSettled(clients.map((client) => client.end()));
  await appDatabase?.destroy();
  for (const id of containers.reverse()) Bun.spawnSync([...docker, 'stop', id]);
  await rm(root, { recursive: true, force: true });
}
