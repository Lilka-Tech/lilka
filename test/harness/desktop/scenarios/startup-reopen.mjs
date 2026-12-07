import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { seedSkillsViaApi } from '../fixtures/datasets/seed-api.ts';
import { prepareStartupFilesystemFault } from '../fixtures/datasets/startup-filesystem-faults.mjs';
import { makeStartupSkillsData } from '../fixtures/datasets/startup-skills.ts';
import {
  assertPrivateDatabase,
  prepareStoppedAdditiveIndexFixture,
  readDiagnosticStorageOracle,
  readMigrationOracle,
} from '../fixtures/schemas/legacy-index-fixture.mjs';

const digest = (value) => createHash('sha256').update(value).digest('hex');
async function eventually(operation, signal, timeoutMs = 30000) {
  const deadline = performance.now() + timeoutMs;
  let last;
  while (performance.now() < deadline) {
    signal?.throwIfAborted();
    try {
      return await operation();
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw last ?? Error('STARTUP_REOPEN_ORACLE_DEADLINE');
}
async function assertPrivatePackage(root, file) {
  const base = await realpath(root),
    actual = await realpath(file),
    rel = path.relative(base, actual),
    stat = await lstat(file);
  if (!stat.isFile() || stat.isSymbolicLink() || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel))
    throw Error('STARTUP_PACKAGE_ESCAPED_PRIVATE_DATA');
}
export async function readStartupMetadata(client, projectId, expectedIds, expectedFileCounts = {}) {
  const expected = new Set(expectedIds);
  const seen = new Set();
  let cursor = null,
    pages = 0,
    bytes = 0,
    totalFixtureFiles = 0;
  do {
    if (++pages > Math.ceil((expectedIds.length + 5000) / 100) + 1) throw Error('STARTUP_CATALOG_CURSOR_CYCLE');
    const page = await client.skillRouter.querySkillCatalog.query({ projectId, includeGlobal: false, limit: 100, cursor });
    const size = Buffer.byteLength(JSON.stringify(page));
    if (size > 1024 * 1024) throw Error('STARTUP_METADATA_PAGE_BUDGET');
    bytes += size;
    for (const item of page.items) {
      if (item.files !== undefined || item.content !== undefined) throw Error('STARTUP_CATALOG_HYDRATED_CONTENT');
      if (item.originProjectId !== projectId) throw Error('STARTUP_CATALOG_SCOPE_ESCAPE');
      if (expected.has(item.id)) {
        if (seen.has(item.id)) throw Error('STARTUP_CATALOG_DUPLICATED_ID');
        if (expectedFileCounts[item.id] !== undefined && item.fileCount !== expectedFileCounts[item.id]) throw Error('STARTUP_CATALOG_FILE_COUNT_MISMATCH');
        if (Number.isInteger(item.fileCount)) totalFixtureFiles += item.fileCount;
        seen.add(item.id);
      }
    }
    cursor = page.nextCursor;
  } while (cursor);
  if (seen.size !== expected.size) throw Error('STARTUP_CATALOG_FIXTURE_MISSING');
  return { pages, bytes, fixtureSkills: seen.size, totalFixtureFiles };
}
async function assertPackages(dataRoot, projectId, dataset) {
  const root = path.join(dataRoot, 'skills', 'projects', projectId);
  let files = 0,
    characters = 0;
  const hash = createHash('sha256');
  for (const skill of dataset.skills)
    for (const file of skill.files) {
      const target = path.join(root, skill.name, file.path);
      await assertPrivatePackage(dataRoot, target);
      const actual = await readFile(target, 'utf8');
      if (digest(actual) !== digest(file.content)) throw Error(`STARTUP_PACKAGE_CONTENT_MISMATCH:${skill.name}/${file.path}`);
      hash.update(skill.name + '\0' + file.path + '\0' + actual + '\0');
      files++;
      characters += actual.length;
    }
  if (files !== dataset.manifest.totalFiles || characters !== dataset.manifest.contentCharacters) throw Error('STARTUP_VOLUME_MISMATCH');
  return { files, characters, sha256: hash.digest('hex') };
}
export async function readStartupObservation(client, { requireNoContent = false, onSnapshot } = {}) {
  const snapshot = await client.skillRouter.querySkillStartupDiagnostics.query();
  if (onSnapshot) await onSnapshot(snapshot);
  if (
    !snapshot.available ||
    !snapshot.bootId ||
    snapshot.phases.length > 9 ||
    snapshot.phases.some(
      (phase) => phase.active !== 0 || phase.sqlInFlight !== 0 || phase.fsInFlight !== 0 || phase.instrumentationFailed !== 0 || phase.countersSaturated,
    )
  )
    throw Error('STARTUP_OBSERVABILITY_UNAVAILABLE');
  const materialization = snapshot.phases.find((phase) => phase.phase === 'skill-materialization');
  if (!materialization || materialization.packagesFailed || snapshot.phases.some((phase) => phase.failed || phase.sqlFailed))
    throw Error('STARTUP_BOOT_PHASE_FAILED');
  if (
    requireNoContent &&
    (materialization.contentSelects !== 0 ||
      materialization.fsContentReads !== 0 ||
      materialization.fsContentWrites !== 0 ||
      materialization.packagesRebuilt !== 0)
  )
    throw Error('STARTUP_UNCHANGED_MATERIALIZATION_READ_CONTENT');
  return snapshot;
}

/** Bounded fixture-only revision/cache metadata; never reads package bodies or mutates cache. */
export async function captureStartupSeedDiagnostics({ client, databasePath, dataRoot, projectId, ids, dataset }) {
  if (typeof projectId !== 'string' || projectId !== path.basename(projectId) || projectId === '..') throw Error('STARTUP_DIAGNOSTIC_FIXTURE_INVALID');
  await assertPrivateDatabase(databasePath, dataRoot);
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  const fixtures = [];
  try {
    for (let index = 0; index < Math.min(ids.length, 16); index++) {
      const id = ids[index],
        name = dataset.skills[index].name;
      if (typeof id !== 'string' || id.length > 128 || typeof name !== 'string' || name !== path.basename(name) || name === '..')
        throw Error('STARTUP_DIAGNOSTIC_FIXTURE_INVALID');
      const row = db
        .query(
          'SELECT length(token) AS tokenCharacters, CASE WHEN length(CAST(token AS BLOB))<=256 THEN token ELSE NULL END AS token FROM skill_package_revision WHERE skillId=? LIMIT 1',
        )
        .get(id);
      const directory = path.join(dataRoot, 'skills', 'projects', projectId, name),
        cache = path.join(dataRoot, 'skill-materialization-cache', digest(directory) + '.json');
      let header;
      try {
        await assertPrivatePackage(dataRoot, cache);
        const stat = await lstat(cache);
        if (stat.size > 131072) header = { status: 'oversized', bytes: stat.size };
        else {
          const state = JSON.parse(await readFile(cache, 'utf8'));
          header = {
            status: 'present',
            bytes: stat.size,
            version: state.version,
            sourceRevision: typeof state.sourceRevision === 'string' ? state.sourceRevision.slice(0, 256) : null,
            sourceRevisionPresent: typeof state.sourceRevision === 'string',
            revision: typeof state.revision === 'string' ? state.revision.slice(0, 256) : null,
            statsBytes: typeof state.stats === 'string' ? Buffer.byteLength(state.stats) : null,
            statsSha256: typeof state.stats === 'string' ? digest(state.stats) : null,
          };
        }
      } catch (error) {
        if (error?.code === 'ENOENT') header = { status: 'missing' };
        else throw error;
      }
      fixtures.push({ skillId: id, revision: row ?? null, cache: header });
    }
  } finally {
    db.close();
  }
  const boot = await client.skillRouter.querySkillStartupDiagnostics.query();
  return {
    stage: 'normal-api-seed-complete-before-any-reopen',
    counterSemantics: {
      packagesRebuilt: 'syncIncremental true/full-sync-or-cache-refresh path, not proof of physical content writes',
      physicalContentWrites: 'fsContentWrites',
    },
    fixtureLimit: 16,
    totalFixtureIds: ids.length,
    omittedFixtureIds: Math.max(0, ids.length - 16),
    fixtures,
    boot,
    packageContentReadByDiagnostic: false,
    cacheWrittenByDiagnostic: false,
  };
}

/** Opt-in real packaged context. First boot is still fresh; every seed is a normal API mutation. No provider is needed. */
export async function verifyStartupReopen(
  context,
  {
    profile = 'small',
    legacyVariants = ['original-index-layout', 'partial-index-upgrade', 'already-indexed'],
    filesystemVariants = ['missing-file', 'interrupted-publication', 'relocated-project-subtree'],
  } = {},
) {
  if (!['small', 'representative', 'large'].includes(profile)) throw Error('STARTUP_PROFILE_NOT_IMPLEMENTED');
  if (
    !Array.isArray(filesystemVariants) ||
    new Set(filesystemVariants).size !== filesystemVariants.length ||
    filesystemVariants.some((value) => !['missing-file', 'interrupted-publication', 'relocated-project-subtree'].includes(value))
  )
    throw Error('STARTUP_FILESYSTEM_VARIANT_INVALID');
  if (!Array.isArray(legacyVariants) || legacyVariants.some((value) => !['original-index-layout', 'partial-index-upgrade', 'already-indexed'].includes(value)))
    throw Error('STARTUP_LEGACY_VARIANT_INVALID');
  let { page, client } = context;
  const { environment, restartApp, signal, mark = () => {} } = context;
  const dataRoot = environment.paths.data,
    databasePath = environment.env.LILKA_DATABASE_PATH;
  const workspace = path.join(environment.paths.workspaces, `startup-reopen-${profile}`);
  await mkdir(workspace, { recursive: true });
  const project = await client.projectRouter.createProject.mutate({
    name: `Startup fixture ${path.basename(environment.root)} ${profile}`,
    localFolderPath: workspace,
  });
  const dataset = makeStartupSkillsData({ profile, seed: `startup-reopen-v1-${profile}` });
  mark('SC02-api-volume-seed-start');
  const ids = await seedSkillsViaApi({ client, projectId: project.id, skills: dataset.skills });
  const expectedFileCounts = Object.fromEntries(ids.map((id, index) => [id, dataset.skills[index].files.length]));
  const baseline = await eventually(() => assertPackages(dataRoot, project.id, dataset), signal);
  const initialMetadata = await readStartupMetadata(client, project.id, ids, expectedFileCounts);
  const migrationsInitial = await readMigrationOracle(databasePath, dataRoot);
  const diagnosticStorage = await readDiagnosticStorageOracle(databasePath, dataRoot);
  if (migrationsInitial.indexes.some((index) => !index.present)) throw Error('STARTUP_INITIAL_MIGRATION_INDEX_MISSING');
  mark('SC02-api-volume-seed-ready');
  const seedDiagnostics = await captureStartupSeedDiagnostics({ client, databasePath, dataRoot, projectId: project.id, ids, dataset });
  await writeFile(path.join(environment.paths.artifacts, 'startup-seed-diagnostics.json'), JSON.stringify(seedDiagnostics, null, 2));
  const warmStarted = performance.now();
  ({ page, client } = await restartApp());
  const warmObservation = await eventually(
    () =>
      readStartupObservation(client, {
        requireNoContent: true,
        onSnapshot: (snapshot) => writeFile(path.join(environment.paths.artifacts, 'startup-observation-warm.json'), JSON.stringify(snapshot, null, 2)),
      }),
    signal,
  );
  const warm = await eventually(() => assertPackages(dataRoot, project.id, dataset), signal);
  if (warm.sha256 !== baseline.sha256) throw Error('STARTUP_WARM_PACKAGE_CHANGED');
  const warmMetadata = await readStartupMetadata(client, project.id, ids, expectedFileCounts);
  const warmObservedMs = performance.now() - warmStarted;
  mark('SC02-unchanged-reopen-validated');
  const victim = dataset.skills[0],
    victimFile = path.join(dataRoot, 'skills', 'projects', project.id, victim.name, 'SKILL.md');
  const restartCorruptedStarted = performance.now();
  ({ page, client } = await restartApp({
    fixtureId: 'sc02-corrupt-one-package-v1',
    prepareStoppedDatabase: async () => {
      signal?.throwIfAborted();
      await assertPrivatePackage(dataRoot, victimFile);
      const before = digest(await readFile(victimFile));
      const corruption = '---\nname: fixture-corrupted\n---\n\nSC02_SYNTHETIC_CORRUPTION';
      await writeFile(victimFile, corruption, 'utf8');
      return {
        kind: 'private-filesystem-corruption',
        file: path.relative(dataRoot, victimFile),
        before,
        after: digest(corruption),
        canonicalDatabaseChanged: false,
      };
    },
  }));
  const repairedObservation = await eventually(() => readStartupObservation(client), signal);
  const repaired = await eventually(() => assertPackages(dataRoot, project.id, dataset), signal);
  if (repaired.sha256 !== baseline.sha256) throw Error('STARTUP_REPAIR_CHANGED_UNRELATED_CONTENT');
  const repairedMetadata = await readStartupMetadata(client, project.id, ids, expectedFileCounts);
  const corruptionObservedMs = performance.now() - restartCorruptedStarted;
  const beforeSchema = await readMigrationOracle(databasePath, dataRoot);
  if (JSON.stringify(beforeSchema.canonical) !== JSON.stringify(migrationsInitial.canonical)) throw Error('STARTUP_REOPEN_CHANGED_CANONICAL_DATABASE_ROWS');
  mark('SC02-corrupted-package-repaired');
  const filesystemCases = [];
  for (const variant of filesystemVariants) {
    let receipt;
    const started = performance.now();
    ({ page, client } = await restartApp({
      fixtureId: `sc02-${variant}-v1`,
      prepareStoppedDatabase: async () => {
        receipt = await prepareStartupFilesystemFault({ dataRoot, projectId: project.id, skillName: victim.name, variant });
        return receipt;
      },
    }));
    const packages = await eventually(() => assertPackages(dataRoot, project.id, dataset), signal);
    if (packages.sha256 !== baseline.sha256) throw Error('STARTUP_FILESYSTEM_REPAIR_CHANGED_UNRELATED_CONTENT');
    await readStartupMetadata(client, project.id, ids, expectedFileCounts);
    const oracle = await readMigrationOracle(databasePath, dataRoot);
    if (JSON.stringify(oracle.canonical) !== JSON.stringify(migrationsInitial.canonical)) throw Error('STARTUP_FILESYSTEM_REPAIR_CHANGED_CANONICAL_DATABASE');
    const observation = await eventually(() => readStartupObservation(client), signal);
    if (observation.bootId === warmObservation.bootId) throw Error('STARTUP_BOOT_OBSERVATION_ID_REUSED');
    filesystemCases.push({ variant, receipt, packages, observation, elapsedObservedMs: performance.now() - started });
    mark(`SC02-${variant}-validated`);
  }
  const schemaCases = [];
  for (const variant of legacyVariants) {
    const started = performance.now();
    let receipt;
    ({ page, client } = await restartApp({
      fixtureId: `sc35-${variant}-v1`,
      prepareStoppedDatabase: async (state) => {
        receipt = await prepareStoppedAdditiveIndexFixture({ ...state, variant });
        return receipt;
      },
    }));
    const oracle = await readMigrationOracle(databasePath, dataRoot);
    if (oracle.indexes.some((index) => !index.present) || oracle.migrations.length !== 2) throw Error('SC35_REOPEN_MIGRATION_INCOMPLETE');
    if (JSON.stringify(oracle.canonical) !== JSON.stringify(receipt.before)) throw Error('SC35_MIGRATION_CHANGED_CANONICAL_ROWS');
    await eventually(() => assertPackages(dataRoot, project.id, dataset), signal);
    await readStartupMetadata(client, project.id, ids, expectedFileCounts);
    schemaCases.push({
      variant,
      scope: 'full-private-app additive-index-layout transformation, not a complete legacy schema',
      indexes: oracle.indexes,
      canonical: oracle.canonical,
      elapsedObservedMs: performance.now() - started,
      synchronizeOverride: false,
    });
    mark(`SC35-${variant}-reopen-validated`);
  }
  await page.evaluate(() => {
    location.hash = '#/projects';
  });
  await page.getByText(project.name, { exact: true }).first().waitFor({ state: 'visible', timeout: 20000 });
  return {
    status: 'passed',
    scenarioIds: ['SC02', 'SC35'],
    projectId: project.id,
    profile,
    fixture: dataset.manifest,
    diagnosticStorage,
    metadata: { initial: initialMetadata, warm: warmMetadata, repaired: repairedMetadata },
    packages: baseline,
    schemaCases,
    filesystemCases,
    observations: { warm: warmObservation, repaired: repairedObservation },
    timings: { warmObservedMs, corruptionObservedMs, clockDomain: 'orchestrator-performance-now', includesOracleIO: true, statisticalPerformance: false },
    coverage: {
      normalApiSeeds: true,
      volumePresentBeforeReopen: true,
      volumePresentBeforeFirstBoot: false,
      samePrivateDatabase: true,
      realProductMigrations: true,
      firstBootFreshGuardUnchanged: true,
      synchronizeOverride: false,
      corruptOnePackage: true,
      stoppedInterruptedPublicationLayout: filesystemVariants.includes('interrupted-publication'),
      actualBootstrapKilledMidPublication: false,
      relocatedProjectMaterialization: filesystemVariants.includes('relocated-project-subtree'),
      dataRootOverrideChanged: false,
      completeLegacySchema: false,
      allSupportedSchemas: false,
      phaseSQLInstrumentation: true,
      unchangedMaterializationZeroContentReadsAsserted: true,
      allBootstrapZeroContentReadsAsserted: false,
      realModels: false,
      realAcps: false,
    },
  };
}
export function createStartupReopenScenario(options = {}) {
  return (context) => verifyStartupReopen(context, options);
}
