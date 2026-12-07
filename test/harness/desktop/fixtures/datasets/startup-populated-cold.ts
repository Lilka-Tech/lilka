import 'reflect-metadata';
import { Database } from 'bun:sqlite';
import { createHash } from 'node:crypto';
import { access, lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { DataSource, getMetadataArgsStorage } from 'typeorm';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { makeStartupSkillsData } from './startup-skills';

export const COLD_STARTUP_KIND = 'sc01-populated-cold-v1';
export async function assertColdOwnedFile(root: string, file: string) {
  const base = await realpath(root),
    stat = await lstat(file),
    actual = await realpath(file),
    relative = path.relative(base, actual);
  if (!stat.isFile() || stat.isSymbolicLink() || !relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative))
    throw Error('COLD_FIXTURE_PRIVATE_REGULAR_DATABASE_REQUIRED');
  return actual;
}
/** Stream rows into the hash; never stringify the whole45/90MB history. */
export function coldCanonical(databasePath: string, skillIds: string[], expectedMigratedProjectId?: string) {
  const db = new Database(databasePath, { readonly: true });
  const ids = new Set(skillIds);
  const skills = createHash('sha256'),
    files = createHash('sha256');
  let skillCount = 0,
    fileCount = 0,
    contentBytes = 0;
  try {
    db.exec('BEGIN');
    for (const row of db
      .query(
        'SELECT id,name,description,installationOrigin,groupId,originCapabilityId,originProjectId,clonedFromSkillId,clonedFromVersion,clonedAt FROM skill_entity ORDER BY id',
      )
      .iterate() as Iterable<{ id: string; originProjectId: string | null }>) {
      if (ids.has(row.id)) {
        if (expectedMigratedProjectId && row.originProjectId !== expectedMigratedProjectId) throw Error('COLD_OWNERSHIP_MIGRATION_TARGET');
        skills.update(JSON.stringify(expectedMigratedProjectId ? { ...row, originProjectId: null } : row)).update('\n');
        skillCount++;
      }
    }
    for (const row of db.query('SELECT id,skillId,path,content FROM skill_file_entity ORDER BY id').iterate() as Iterable<{
      skillId: string;
      content: string;
    }>) {
      if (ids.has(row.skillId)) {
        files.update(JSON.stringify(row)).update('\n');
        fileCount++;
        contentBytes += Buffer.byteLength(row.content);
      }
    }
    db.exec('ROLLBACK');
  } finally {
    db.close();
  }
  return { skillCount, fileCount, contentBytes, skillsSha256: skills.digest('hex'), filesSha256: files.digest('hex') };
}
/** Production entity schema, no packaged process/bootstrap/API before this seed. No providers or endpoints exist. */
export async function preparePopulatedColdFixture({
  environment,
  build,
  profile = 'representative',
  datasetOptions = {},
  signal,
}: {
  environment: { runId: string; root: string; paths: { data: string }; env: Record<string, string> };
  build: { sourceFingerprint: string };
  profile?: 'small' | 'representative' | 'large';
  datasetOptions?: { seed?: string };
  signal?: AbortSignal;
}) {
  signal?.throwIfAborted();
  if (!environment.runId || !build.sourceFingerprint || !['small', 'representative', 'large'].includes(profile)) throw Error('COLD_FIXTURE_DESCRIPTOR_INVALID');
  const root = await realpath(environment.root),
    dataRoot = await realpath(environment.paths.data);
  const rel = path.relative(root, dataRoot);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw Error('COLD_FIXTURE_ROOT_ESCAPE');
  const databasePath = environment.env.LILKA_DATABASE_PATH;
  if (!databasePath || path.dirname(path.resolve(databasePath)) !== dataRoot) throw Error('COLD_FIXTURE_DATABASE_LOCATION');
  try {
    await access(databasePath);
    throw Error('COLD_FIXTURE_REQUIRES_ABSENT_DATABASE');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  try {
    await access(path.join(dataRoot, 'skills'));
    throw Error('COLD_FIXTURE_REQUIRES_NO_MATERIALIZATION');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  signal?.throwIfAborted();
  const dataset = makeStartupSkillsData({ ...datasetOptions, profile });
  const sourceRoot = path.resolve(import.meta.dir, '../../../../../src/server/lilka');
  const entityPaths = [];
  for await (const file of new Bun.Glob('**/*.entity.ts').scan({ cwd: sourceRoot, absolute: true })) {
    if (entityPaths.length >= 128) throw Error('COLD_ENTITY_MANIFEST_LIMIT');
    entityPaths.push(file);
  }
  signal?.throwIfAborted();
  for (const file of entityPaths.sort()) await import(file);
  const exported = new Set<Function>();
  for (const file of entityPaths) {
    const module = await import(file);
    for (const value of Object.values(module))
      if (typeof value === 'function' && getMetadataArgsStorage().tables.some((table) => table.target === value)) exported.add(value);
  }
  if (exported.size < 70 || exported.size > 128) throw Error('COLD_ENTITY_SCHEMA_INCOMPLETE');
  const db = await new DataSource({ type: 'sqlite', database: databasePath, entities: [...exported], synchronize: true, logging: false }).initialize();
  try {
    await db.transaction(async (manager) => {
      for (const skill of dataset.skills) {
        signal?.throwIfAborted();
        await manager.insert(SkillEntity, {
          id: skill.id,
          name: skill.name,
          description: skill.description,
          installationOrigin: 'local',
          originProjectId: null,
        });
        for (const file of skill.files) {
          signal?.throwIfAborted();
          await manager.query('INSERT INTO skill_file_entity(id,skillId,path,content) VALUES(?,?,?,?)', [file.id, skill.id, file.path, file.content]);
        }
      }
    });
  } finally {
    await db.destroy();
  }
  signal?.throwIfAborted();
  await assertColdOwnedFile(root, databasePath);
  const canonical = coldCanonical(
    databasePath,
    dataset.skills.map((s) => s.id),
  );
  if (
    canonical.skillCount !== dataset.skills.length ||
    canonical.fileCount !== dataset.manifest.totalFiles ||
    canonical.contentBytes !== dataset.manifest.contentBytes
  )
    throw Error('COLD_FIXTURE_SEED_COUNTS');
  return {
    version: 1,
    kind: COLD_STARTUP_KIND,
    runId: environment.runId,
    root,
    databasePath,
    sourceFingerprint: build.sourceFingerprint,
    projectId: null,
    scope: 'global',
    profile,
    skillCount: canonical.skillCount,
    fileCount: canonical.fileCount,
    contentBytes: canonical.contentBytes,
    canonicalSha256: createHash('sha256').update(JSON.stringify(canonical)).digest('hex'),
    canonical,
    datasetManifest: dataset.manifest,
    skillIds: dataset.skills.map((s) => s.id),
    endpointPolicy: 'no-provider-or-network-config',
    firstPackagedLaunch: true,
    materializationBeforeLaunch: 'absent',
    schemaSource: 'all actual Lilka entity exports synchronized; versioned migrations and app bootstrap have NOT run',
    entityFileCount: entityPaths.length,
    entityCount: exported.size,
  };
}

export function coldDefaultProject(databasePath: string, privateHome: string) {
  const db = new Database(databasePath, { readonly: true });
  try {
    const rows = db.query('SELECT id,localFolderPath FROM project_entity WHERE localFolderPath=? LIMIT 2').all(privateHome) as Array<{
      id: string;
      localFolderPath: string;
    }>;
    if (rows.length !== 1 || rows[0].localFolderPath !== privateHome) throw Error('COLD_VERIFIED_HOME_PROJECT_REQUIRED');
    return rows[0].id;
  } finally {
    db.close();
  }
}
