import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import path from 'node:path';
import { performance as perfHooksPerformance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { coldCanonical, preparePopulatedColdFixture } from '../../fixtures/datasets/startup-populated-cold';
import { installStartupCpuProbe } from '../../fixtures/native/startup-cpu-preload.mjs';
import { validateColdStartupDescriptor } from '../../runner/cold-startup-preflight.mjs';
import { main, ownColdPlatformServer, parseColdStartupArguments } from '../../runner/startup-populated-cold-cli.mjs';
import { matchStartupPhaseCpu } from '../startup-populated-cold.mjs';

async function owned() {
  if (!process.env.LILKA_DATA_DIR) throw Error('PRIVATE_H01_REQUIRED');
  const root = await mkdtemp(path.join(process.env.LILKA_DATA_DIR, 'cold-startup-'));
  const data = path.join(root, 'data');
  await mkdir(data);
  return {
    root,
    environment: { root, runId: randomUUID(), paths: { data }, env: { LILKA_DATABASE_PATH: path.join(data, 'lilka.db') } },
    close: () => rm(root, { recursive: true, force: true }),
  };
}
test('actual complete entity schema seeded before any app boot; fileSQLite exact counts/digests survive reopen without materialization or endpoints', async () => {
  const f = await owned();
  try {
    const descriptor = await preparePopulatedColdFixture({ environment: f.environment, build: { sourceFingerprint: 'a'.repeat(64) }, profile: 'small' });
    expect(descriptor.entityCount).toBeGreaterThan(70);
    expect(descriptor.skillCount).toBe(10);
    expect(descriptor.fileCount).toBe(100);
    expect(descriptor.contentBytes).toBe(64000);
    expect(coldCanonical(descriptor.databasePath, descriptor.skillIds)).toEqual(descriptor.canonical);
    expect(
      await access(path.join(f.environment.paths.data, 'skills')).then(
        () => true,
        () => false,
      ),
    ).toBe(false);
    const db = new Database(descriptor.databasePath, { readonly: true });
    try {
      for (const table of ['provider_entity', 'model_entity', 'project_entity', 'conversation_entity'])
        expect(db.query(`SELECT COUNT(*) n FROM ${table}`).get()).toEqual({ n: 0 });
    } finally {
      db.close();
    }
    await expect(preparePopulatedColdFixture({ environment: f.environment, build: { sourceFingerprint: 'a'.repeat(64) }, profile: 'small' })).rejects.toThrow(
      'COLD_FIXTURE_REQUIRES_ABSENT_DATABASE',
    );
    expect(
      (await validateColdStartupDescriptor({ descriptor, environment: f.environment, build: { sourceFingerprint: 'a'.repeat(64) } })).preflight
        .networkConfigurationRows,
    ).toBe(0);
    await expect(
      validateColdStartupDescriptor({
        descriptor: { ...descriptor, runId: randomUUID() },
        environment: f.environment,
        build: { sourceFingerprint: 'a'.repeat(64) },
      }),
    ).rejects.toThrow('CAPABILITY_MISMATCH');
    const attack = new Database(descriptor.databasePath);
    try {
      attack.exec("CREATE TABLE hidden_endpoint(value TEXT);INSERT INTO hidden_endpoint VALUES('https://personal.example')");
    } finally {
      attack.close();
    }
    await expect(validateColdStartupDescriptor({ descriptor, environment: f.environment, build: { sourceFingerprint: 'a'.repeat(64) } })).rejects.toThrow(
      'UNREVIEWED_SEEDED_TABLE:hidden_endpoint',
    );
    const restore = new Database(descriptor.databasePath);
    try {
      restore.exec('DROP TABLE hidden_endpoint');
    } finally {
      restore.close();
    }
    const move = new Database(descriptor.databasePath);
    try {
      move.query('UPDATE skill_entity SET originProjectId=?').run('verified-home-project');
    } finally {
      move.close();
    }
    expect(coldCanonical(descriptor.databasePath, descriptor.skillIds, 'verified-home-project')).toEqual(descriptor.canonical);
    expect(() => coldCanonical(descriptor.databasePath, descriptor.skillIds, 'foreign')).toThrow('OWNERSHIP_MIGRATION_TARGET');
    const db2 = new Database(descriptor.databasePath);
    try {
      db2.query('UPDATE skill_file_entity SET content=? WHERE id=(SELECT id FROM skill_file_entity LIMIT 1)').run('CORRUPT');
    } finally {
      db2.close();
    }
    expect(coldCanonical(descriptor.databasePath, descriptor.skillIds)).not.toEqual(descriptor.canonical);
  } finally {
    await f.close();
  }
});
test('exact phase CPU boundary matching is inclusive and failclosed on missing/saturated/wrong probe; native Bun performance forwarding measured separately', async () => {
  const f = await owned();
  try {
    const directory = path.join(f.root, 'cpu');
    await mkdir(directory);
    const nonce = randomBytes(24).toString('hex');
    await writeFile(path.join(directory, 'capability.json'), JSON.stringify({ kind: 'sc01-cpu-preload-v1', nonce }));
    let now = 1,
      cpu = 10;
    const perf = {
      now() {
        return now++;
      },
    };
    const probe = installStartupCpuProbe({
      directory,
      nonce,
      performanceObject: perf,
      cpuUsage: () => ({ user: (cpu += 10), system: cpu }),
      pid: 123,
      maxSamples: 4,
    });
    const first = perf.now(),
      last = perf.now();
    probe.flush();
    const data = JSON.parse(await Bun.file(path.join(directory, '123.json')).text());
    const diagnostics = { phases: [{ phase: 'database-initialize', invocations: 1, firstStartedAtMs: first, lastEndedAtMs: last }] };
    expect(matchStartupPhaseCpu(diagnostics, data).phases[0].userCpuMicroseconds).toBe(10);
    expect(() => matchStartupPhaseCpu(diagnostics, { ...data, saturated: true })).toThrow('UNAVAILABLE');
    expect(() => matchStartupPhaseCpu({ ...diagnostics, phases: [{ ...diagnostics.phases[0], lastEndedAtMs: 999 }] }, data)).toThrow('BOUNDARY_MISSING');
    probe.close();
    expect(perf.now()).toBe(3);
    const native = installStartupCpuProbe({ directory, nonce });
    const nativeNow = perfHooksPerformance.now();
    native.flush();
    const file = JSON.parse(await Bun.file(path.join(directory, `${process.pid}.json`)).text());
    expect(file.samples.some((r: number[]) => r[0] === nativeNow)).toBe(true);
    expect(file.samples[0][1]).toBeGreaterThanOrEqual(0);
    native.close();
  } finally {
    await f.close();
  }
});

test('cold CLI requires exact unique explicit inputs and no unknown capability flags', () => {
  const args = [
    '--execute-owned-populated-cold',
    '--profile=representative',
    '--app=/private/app',
    '--receipt=/private/receipt',
    '--output=/private/out',
    '--font-asset=/private/font',
  ];
  expect(parseColdStartupArguments(args).profile).toBe('representative');
  for (const invalid of [
    [...args, '--profile=large'],
    [...args, '--unknown'],
    args.filter((x) => !x.startsWith('--receipt=')),
    [...args, '--execute-owned-populated-cold'],
    args.map((x) => (x === '--app=/private/app' ? '--app=relative' : x)),
  ])
    expect(() => parseColdStartupArguments(invalid)).toThrow();
});

test('actual Bun BUN_OPTIONS preload records CPU timestamps from node:perf_hooks before child exits', async () => {
  const f = await owned();
  try {
    const directory = path.join(f.root, 'preload-child');
    await mkdir(directory);
    const nonce = randomBytes(24).toString('hex');
    await writeFile(path.join(directory, 'capability.json'), JSON.stringify({ kind: 'sc01-cpu-preload-v1', nonce }));
    const preload = fileURLToPath(new URL('../../fixtures/native/startup-cpu-preload.mjs', import.meta.url));
    const result = await promisify(execFile)(
      process.execPath,
      ['--no-env-file', '-e', "import {performance} from 'node:perf_hooks';console.log(JSON.stringify({pid:process.pid,stamp:performance.now()}));"],
      {
        env: { ...process.env, BUN_OPTIONS: '--preload=' + preload, LILKA_STARTUP_CPU_DIRECTORY: directory, LILKA_STARTUP_CPU_NONCE: nonce },
        timeout: 3000,
        maxBuffer: 16384,
      },
    );
    const wire = JSON.parse(result.stdout.trim()),
      probe = JSON.parse(await Bun.file(path.join(directory, `${wire.pid}.json`)).text());
    expect(probe.nonce).toBe(nonce);
    expect(probe.closed).toBe(true);
    expect(probe.samples.some((row: number[]) => row[0] === wire.stamp)).toBe(true);
  } finally {
    await f.close();
  }
});

test('actual Bun HTTP fixture closes listener and live sockets once; repeated close uses the same settled proof', async () => {
  const server = createServer((_request, response) => {
      response.writeHead(200);
      response.write('held');
    }),
    owner = ownColdPlatformServer(server);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = (server.address() as { port: number }).port;
  const socket = connect(port, '127.0.0.1');
  socket.on('error', () => {});
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('error', reject);
  });
  const responseBytes = new Promise<Buffer>((resolve) => socket.once('data', resolve));
  socket.write('GET /owned HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n');
  expect((await responseBytes).toString()).toContain('held');
  const closed = new Promise<void>((resolve) => socket.once('close', () => resolve()));
  const first = owner.close();
  expect(owner.close()).toBe(first);
  expect((await first).status).toBe('actual-http-server-closed');
  await closed;
  expect(server.listening).toBe(false);
  expect(socket.destroyed).toBe(true);
  expect((await owner.close()).remainingSockets).toBe(0);
});
test('real HTTP close callback failure remains rejected after actual listener close; pre-aborted CLI never prepares or launches', async () => {
  const server = createServer((_request, response) => response.end('ok')),
    owner = ownColdPlatformServer(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const original = server.close.bind(server);
  server.close = ((callback?: (error?: Error) => void) => original(() => callback?.(Error('REAL_CLOSE_CALLBACK_FAILURE')))) as typeof server.close;
  await expect(owner.close()).rejects.toThrow('REAL_CLOSE_CALLBACK_FAILURE');
  expect(server.listening).toBe(false);
  const controller = new AbortController();
  controller.abort(Error('PREABORT_NO_LAUNCH'));
  await expect(main([], { signal: controller.signal })).rejects.toThrow('PREABORT_NO_LAUNCH');
});
