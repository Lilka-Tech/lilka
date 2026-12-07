import { Database } from 'bun:sqlite';
import { createHash } from 'node:crypto';
import { lstat, readdir, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { coldCanonical, coldDefaultProject } from '../fixtures/datasets/startup-populated-cold.ts';
import { makeStartupSkillsData } from '../fixtures/datasets/startup-skills.ts';
import { readStartupObservation } from './startup-reopen.mjs';
export function matchStartupPhaseCpu(diagnostics, probe) {
  if (
    probe?.kind !== 'sc01-cpu-preload-v1' ||
    probe.measurementOnly !== true ||
    probe.failed ||
    probe.saturated ||
    !Number.isSafeInteger(probe.pid) ||
    probe.samples.length > 262144
  )
    throw Error('COLD_PHASE_CPU_UNAVAILABLE');
  const samples = new Map();
  for (const row of probe.samples) {
    if (!Array.isArray(row) || row.length !== 3 || !row.every(Number.isFinite) || row[1] < 0 || row[2] < 0 || samples.has(row[0]))
      throw Error('COLD_PHASE_CPU_SAMPLE_INVALID');
    samples.set(row[0], row);
  }
  const phases = [];
  for (const phase of diagnostics.phases) {
    if (phase.invocations < 1) continue;
    const first = samples.get(phase.firstStartedAtMs),
      last = samples.get(phase.lastEndedAtMs);
    if (!first || !last || last[1] < first[1] || last[2] < first[2]) throw Error('COLD_PHASE_CPU_EXACT_BOUNDARY_MISSING:' + phase.phase);
    phases.push({
      phase: phase.phase,
      invocations: phase.invocations,
      firstStartedAtMs: first[0],
      lastEndedAtMs: last[0],
      userCpuMicroseconds: last[1] - first[1],
      systemCpuMicroseconds: last[2] - first[2],
      pid: probe.pid,
      meaning: 'Whole-process inclusive CPU between first start/last end; nested/parallel work overlaps, not additive or exclusive.',
    });
  }
  return {
    measurementOnly: true,
    observerOverhead: 'CPU sample on every performance.now call plus bounded periodic private-file flush; not a valid uninstrumented latency comparison',
    phases,
  };
}
export async function verifyPopulatedColdStartup(context, { descriptor, cpuDirectory, cpuNonce }) {
  const { client, environment, signal } = context;
  signal?.throwIfAborted();
  const dataset = makeStartupSkillsData({ profile: descriptor.profile });
  if (dataset.manifest.sha256 !== descriptor.datasetManifest.sha256) throw Error('COLD_DATASET_IDENTITY');
  let diagnostics;
  for (let attempt = 0; attempt < 1200; attempt++) {
    signal?.throwIfAborted();
    try {
      diagnostics = await readStartupObservation(client);
      if (!diagnostics.phases.some((p) => p.phase === 'bootstrap-deferred' && p.invocations > 0)) throw Error('COLD_DEFERRED_NOT_OBSERVED');
      break;
    } catch (error) {
      if (attempt === 1199) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  const migratedProjectId = coldDefaultProject(environment.env.LILKA_DATABASE_PATH, environment.env.HOME);
  const before = descriptor.canonical,
    after = coldCanonical(environment.env.LILKA_DATABASE_PATH, descriptor.skillIds),
    projected = coldCanonical(environment.env.LILKA_DATABASE_PATH, descriptor.skillIds, migratedProjectId);
  if (JSON.stringify(before) !== JSON.stringify(projected)) throw Error('COLD_CANONICAL_CHANGED');
  const seen = new Set();
  let cursor = null,
    pages = 0;
  do {
    signal?.throwIfAborted();
    if (++pages > 64) throw Error('COLD_CATALOG_PAGE_LIMIT');
    const page = await client.skillRouter.querySkillCatalog.query({ projectId: migratedProjectId, includeGlobal: false, limit: 100, cursor });
    for (const item of page.items)
      if (descriptor.skillIds.includes(item.id)) {
        if (seen.has(item.id) || item.files !== undefined || item.content !== undefined) throw Error('COLD_CATALOG_INVALID');
        seen.add(item.id);
      }
    cursor = page.nextCursor;
  } while (cursor);
  if (seen.size !== descriptor.skillCount) throw Error('COLD_CATALOG_MISSING');
  const hash = createHash('sha256');
  let files = 0,
    bytes = 0;
  for (const skill of dataset.skills) {
    const packageRoot = path.join(environment.paths.data, 'skills', 'projects', migratedProjectId, skill.name),
      stack = [{ directory: packageRoot, relative: '' }],
      actualFiles = [];
    while (stack.length) {
      const current = stack.pop();
      for (const item of await readdir(current.directory, { withFileTypes: true })) {
        if (item.isSymbolicLink()) throw Error('COLD_PACKAGE_SYMLINK');
        const relative = path.posix.join(current.relative, item.name);
        if (item.isDirectory()) stack.push({ directory: path.join(current.directory, item.name), relative });
        else if (item.isFile()) actualFiles.push(relative);
        else throw Error('COLD_PACKAGE_SPECIAL_FILE');
        if (actualFiles.length + stack.length > 1024) throw Error('COLD_PACKAGE_FILE_BOUND');
      }
    }
    if (JSON.stringify(actualFiles.sort()) !== JSON.stringify(skill.files.map((file) => file.path).sort())) throw Error('COLD_PACKAGE_EXTRA_OR_MISSING');
  }
  for (const skill of dataset.skills)
    for (const file of skill.files) {
      signal?.throwIfAborted();
      const target = path.join(environment.paths.data, 'skills', 'projects', migratedProjectId, skill.name, file.path),
        actual = await realpath(target),
        rel = path.relative(await realpath(environment.paths.data), actual),
        stat = await lstat(target);
      if (stat.isSymbolicLink() || !stat.isFile() || rel.startsWith('..') || path.isAbsolute(rel)) throw Error('COLD_PACKAGE_ESCAPE');
      const content = await readFile(target);
      if (!content.equals(Buffer.from(file.content))) throw Error('COLD_PACKAGE_CONTENT');
      hash.update(skill.id + '\0' + file.path + '\0').update(content);
      files++;
      bytes += content.length;
    }
  if (files !== descriptor.fileCount || bytes !== descriptor.contentBytes) throw Error('COLD_PACKAGE_VOLUME');
  const inferenceCounts = {};
  const readonlyDb = new Database(environment.env.LILKA_DATABASE_PATH, { readonly: true });
  try {
    for (const table of ['conversation_generation_run_entity', 'execution_model_call_entity']) {
      const row = readonlyDb.query(`SELECT COUNT(*) n FROM ${table}`).get();
      if (row.n !== 0) throw Error('COLD_UNEXPECTED_PERSISTED_INFERENCE');
      inferenceCounts[table] = row.n;
    }
  } finally {
    readonlyDb.close();
  }
  const memory = await client.messageRouter.queryGenerationResourceDiagnostics.query();
  const pid = memory.backendProcessMemory?.pid;
  if (!Number.isSafeInteger(pid)) throw Error('COLD_CPU_BACKEND_PID');
  let probe;
  for (let attempt = 0; attempt < 30; attempt++) {
    signal?.throwIfAborted();
    try {
      probe = JSON.parse(await readFile(path.join(cpuDirectory, `${pid}.json`), 'utf8'));
      if (probe.nonce !== cpuNonce || probe.pid !== pid) throw Error('COLD_CPU_IDENTITY');
      matchStartupPhaseCpu(diagnostics, probe);
      break;
    } catch (error) {
      if (attempt === 29) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  const result = {
    status: 'passed',
    kind: 'populated-before-first-packaged-process',
    profile: descriptor.profile,
    descriptor,
    canonicalBefore: before,
    canonicalAfter: after,
    canonicalAfterExpectedScopeProjection: projected,
    ownershipMigration: {
      field: 'skill_entity.originProjectId',
      from: null,
      to: migratedProjectId,
      targetVerifiedBy: 'project_entity.localFolderPath equals private HOME',
      allOtherCanonicalFieldsAndFileContentUnchanged: true,
    },
    catalog: { pages, fixtureSkills: seen.size },
    packages: { files, bytes, sha256: hash.digest('hex') },
    diagnostics,
    inferenceCounts,
    inferenceScope: 'Persisted generation/modelcall rows zero; not universal network interception',
    cpu: matchStartupPhaseCpu(diagnostics, probe),
    performanceAcceptance: false,
    scope:
      'Actual first packaged process sees prepopulated full entity DB; no earlier app/API seed/reopen. Schema preparation is fixture work, not packaged startup timing.',
  };
  await writeFile(path.join(environment.paths.artifacts, 'startup-populated-cold.json'), JSON.stringify(result, null, 2));
  return result;
}
