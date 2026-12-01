import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

function replaceOnce(source, before, after, file) {
  if (!source.includes(before)) throw new Error(`Candidate source drift: ${file}`);
  return source.replace(before, after);
}

/** Builds an isolated candidate; never writes to the working repository's src. */
export async function prepareDataCandidate({ candidateRoot, repoRoot }) {
  if (!path.isAbsolute(candidateRoot) || !path.isAbsolute(repoRoot) || candidateRoot === repoRoot || !candidateRoot.includes('lilka-quality-'))
    throw new Error('PRIVATE_CANDIDATE_ROOT_REQUIRED');
  await mkdir(path.join(candidateRoot, 'src'), { recursive: true });
  await cp(path.join(repoRoot, 'src/server'), path.join(candidateRoot, 'src/server'), { recursive: true });
  await cp(path.join(repoRoot, 'src/shared'), path.join(candidateRoot, 'src/shared'), { recursive: true });
  await cp(path.join(repoRoot, 'test/harness/desktop'), path.join(candidateRoot, 'test/harness/desktop'), { recursive: true });
  await symlink(path.join(repoRoot, 'node_modules'), path.join(candidateRoot, 'node_modules'));
  const config = JSON.parse(await readFile(path.join(repoRoot, 'tsconfig.json'), 'utf8'));
  config.compilerOptions.baseUrl = candidateRoot;
  await writeFile(path.join(candidateRoot, 'tsconfig.json'), JSON.stringify(config));
  const changed = [];
  async function edit(file, transform) {
    const before = await readFile(path.join(repoRoot, file), 'utf8');
    const after = transform(before);
    await writeFile(path.join(candidateRoot, file), after);
    changed.push({ file, before, after, beforeSha256: createHash('sha256').update(before).digest('hex') });
  }
  await edit('src/server/lilka/skills/domain/entities/skill-file.entity.ts', (source) =>
    source
      .replace('Column, Entity, ManyToOne, PrimaryGeneratedColumn,', 'Column, Entity, Index, ManyToOne, PrimaryGeneratedColumn, RelationId,')
      .replace('  @ManyToOne(', "  @Index('IDX_skill_file_entity_skillId')\n  @ManyToOne(")
      .replace(
        '  skill!: Relation<SkillEntity>;',
        '  skill!: Relation<SkillEntity>;\n\n  @RelationId((file: SkillFileEntity) => file.skill)\n  skillId!: UUID;',
      ),
  );
  await edit('src/server/lilka/bootstrap/initialize-lilka-data-source.ts', (source) =>
    source
      .replace(
        '/** Runs before Nest',
        `export const SKILL_FILE_LOOKUP_MIGRATION_ID = '202610210001-skill-file-lookup';

export async function migrateSkillFileLookupSchema(dataSource: DataSource): Promise<void> {
  if (dataSource.options.type !== 'sqlite') return;
  await runSerializedTransaction(dataSource, async (manager) => {
    const [table] = await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name='skill_file_entity'");
    if (!table) return;
    await manager.query('CREATE INDEX IF NOT EXISTS "IDX_skill_file_entity_skillId" ON "skill_file_entity" ("skillId")');
    await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [SKILL_FILE_LOOKUP_MIGRATION_ID, JSON.stringify({ kind: 'additive-index', table: 'skill_file_entity', column: 'skillId' })]);
  });
}

/** Runs before Nest`,
      )
      .replace(
        '    await migrateCustomModelSchema(dataSource);',
        '    await migrateCustomModelSchema(dataSource);\n    await migrateSkillFileLookupSchema(dataSource);',
      ),
  );
  await edit('src/server/lilka/skills/domain/repositories/skill.repository.ts', (source) =>
    source
      .replace(
        'export abstract class SkillRepository {',
        `export interface SkillQueryScope {
  projectId?: string;
  includeGlobal?: boolean;
  includeReadOnly?: boolean;
}

export abstract class SkillRepository {`,
      )
      .replace('abstract findAll():', 'abstract findAll(options?: SkillQueryScope):'),
  );
  await edit('src/server/lilka/skills/outbound/adapters/skill.repository.adapter.ts', (input) => {
    let source = input
      .replace('DeleteResult, In, IsNull, Repository', 'DeleteResult, Equal, In, IsNull, Not, Or, Repository')
      .replace('SkillRepository, SkillWithFiles', 'SkillRepository, SkillWithFiles, type SkillQueryScope');
    source = replaceOnce(
      source,
      `  private hydrateFilesForMany(skills: SkillEntity[]): Promise<SkillWithFiles[]> {
    return Promise.all(skills.map((skill) => this.hydrateFiles(skill)));
  }`,
      `  private async hydrateFilesForMany(skills: SkillEntity[]): Promise<SkillWithFiles[]> {
    const filesBySkill = new Map<string, SkillFileEntity[]>();
    // Stay below conservative SQLite parameter limits, independent of package count.
    const batchSize = 500;
    for (let offset = 0; offset < skills.length; offset += batchSize) {
      const ids = skills.slice(offset, offset + batchSize).map((skill) => skill.id);
      const files = await this.fileRepo.find({ where: { skill: { id: In(ids) } } });
      for (const file of files) {
        const entries = filesBySkill.get(file.skillId) ?? [];
        entries.push(file);
        filesBySkill.set(file.skillId, entries);
      }
    }
    return skills.map((skill) => Object.assign(skill, { files: SkillFilePathPolicy.filterSkillFiles(filesBySkill.get(skill.id) ?? []) }));
  }`,
      'hydrateFilesForMany',
    );
    source = source
      .replace('  async findAll(): Promise<SkillWithFiles[]> {', '  async findAll(options: SkillQueryScope = {}): Promise<SkillWithFiles[]> {')
      .replace(
        "    const skills = await this.repo.find({ relations: ['group'] });",
        `    const scope = options.projectId
      ? [{ originProjectId: options.projectId }, ...((options.includeGlobal ?? true) && options.includeReadOnly !== false ? [{ originProjectId: Or(IsNull(), Equal('')) }] : [])]
      : [{ ...((options.includeGlobal === false || options.includeReadOnly === false) ? { originProjectId: Not(Or(IsNull(), Equal(''))) } : {}) }];
    const where = scope.map((entry) => ({ ...entry, ...(options.includeReadOnly === false ? { originCapabilityId: Or(IsNull(), Equal('')) } : {}) }));
    const skills = await this.repo.find({ where, relations: ['group'] });`,
      );
    return source;
  });
  await edit('src/server/lilka/skills/domain/use-cases/query-skills.use-case.ts', (source) =>
    source.replace('this.skillRepository.findAll()', 'this.skillRepository.findAll(options)'),
  );
  await edit('src/server/lilka/memories/domain/services/native-memory-sync-worker.service.ts', (source) =>
    source.replace(
      `        const result = await this.migration.migrate(input);
        if (result.conflicts) continue;
        await this.projection.reconcile(input);`,
      `        // Migration owns the projection reconciliation for both activated and new scopes.
        await this.migration.migrate(input);`,
    ),
  );
  await edit('src/server/lilka/memories/domain/services/native-memory-projection.service.ts', (input) => {
    let source = input.replace('import { runSerializedTransaction }', 'import { runSerializedTransaction, serializeDataSourceWrite }');
    source = replaceOnce(
      source,
      `    await runSerializedTransaction(this.store.db, async (manager) => {
      await manager.query(
        'INSERT INTO native_memory_projection VALUES (?,?,?,?,?,?) ON CONFLICT(scope,root,path) DO UPDATE SET base=excluded.base,conflict=excluded.conflict,error=excluded.error',
        [nativeMemoryScope(input), root, path, base, conflict, error],
      );
    });`,
      `    await serializeDataSourceWrite(this.store.db, async () => {
      const scope = nativeMemoryScope(input);
      const [current] = await this.store.db.query('SELECT base,conflict,error FROM native_memory_projection WHERE scope=? AND root=? AND path=?', [scope, root, path]);
      if (current && current.base === base && current.conflict === conflict && current.error === error) return;
      await runSerializedTransaction(this.store.db, (manager) => manager.query(
        'INSERT INTO native_memory_projection VALUES (?,?,?,?,?,?) ON CONFLICT(scope,root,path) DO UPDATE SET base=excluded.base,conflict=excluded.conflict,error=excluded.error',
        [scope, root, path, base, conflict, error],
      ));
    });`,
      'projection checkpoint',
    );
    source = replaceOnce(
      source,
      `    await runSerializedTransaction(this.store.db, (manager) =>
      manager.query('DELETE FROM native_memory_outbox WHERE scope=? AND path=? AND revision=?', [nativeMemoryScope(input), path, revision]),
    );`,
      `    await serializeDataSourceWrite(this.store.db, async () => {
      const parameters = [nativeMemoryScope(input), path, revision];
      const [pending] = await this.store.db.query('SELECT 1 FROM native_memory_outbox WHERE scope=? AND path=? AND revision=?', parameters);
      if (!pending) return;
      await runSerializedTransaction(this.store.db, (manager) => manager.query('DELETE FROM native_memory_outbox WHERE scope=? AND path=? AND revision=?', parameters));
    });`,
      'projection acknowledge',
    );
    return source;
  });
  return changed;
}

export async function prepareDataCandidateTests({ candidateRoot, repoRoot }) {
  const file = 'test/harness/desktop/scenarios/backend/data-regressions.test.ts';
  const before = await readFile(path.join(repoRoot, file), 'utf8');
  let after = before.replace('D01-D04 baseline defect reproductions (not fixed acceptance)', 'D01 D02 D04 candidate acceptance; D03 remains baseline pending');
  after = after
    .replace('baseline D01 reproduces a full scan rather than an indexed skillId lookup', 'D01 indexes skillId in the file-backed database')
    .replace('/SCAN skill_file_entity/i', '/SEARCH .*USING INDEX/i');
  after = after
    .replace('baseline D01 reproduces one content query per skill', 'D01 batches file hydration within SQLite bind limits')
    .replace(
      'expect(contentQueries.length).toBe(fixture.dataset.manifest.skillCount);',
      'expect(contentQueries.length).toBe(Math.ceil(fixture.dataset.manifest.skillCount / 500));',
    );
  after = after
    .replace('baseline D02 reproduces scope filtering after global SQL materialization', 'D02 scopes package reads in SQL')
    .replace(
      "expect(skillRead).not.toContain('WHERE');",
      "expect(skillRead).toContain('WHERE');\n      expect(skillRead?.slice(skillRead.indexOf('WHERE'))).toContain('originProjectId');",
    );
  after = after
    .replace('baseline D04 reproduces duplicate reconciliations and noop writes', 'D04 reconciles once per scope without writing on no change')
    .replace('expect(result.idle.reconciliations).toBe(result.idle.scopes * 2);', 'expect(result.idle.reconciliations).toBe(result.idle.scopes);')
    .replace('expect(result.idle.writes).toBeGreaterThan(0);', 'expect(result.idle.writes).toBe(0);');
  after += `

it('D01 existing-db lookup migration is idempotent and preserves files', async () => {
  const fixture = await createDataFixture(root('legacy-index'));
  try {
    const { migrateSkillFileLookupSchema } = await import('../../../../../src/server/lilka/bootstrap/initialize-lilka-data-source');
    await fixture.db.query('DROP INDEX "IDX_skill_file_entity_skillId"');
    await migrateSkillFileLookupSchema(fixture.db); await migrateSkillFileLookupSchema(fixture.db);
    expect((await fixture.db.query('SELECT COUNT(*) count FROM skill_file_entity'))[0].count).toBe(fixture.dataset.manifest.totalFiles);
    const plan = await fixture.db.query('EXPLAIN QUERY PLAN SELECT * FROM skill_file_entity WHERE skillId=?', [fixture.dataset.skills[0].id]);
    expect(plan.some((row: { detail: string }) => /USING INDEX/.test(row.detail))).toBe(true);
  } finally { await fixture.db.destroy(); }
});

it('D01 large IN batches preserve all files and missing/duplicate ID semantics', async () => {
  const fixture = await createDataFixture(root('batch-boundary'), 'representative');
  try {
    const ids = fixture.dataset.skills.map(skill => skill.id);
    fixture.metrics.reset();
    const rows = await fixture.repository.findByIds([...ids, ids[0], '00000000-0000-4000-a000-000000000000']);
    expect(rows.length).toBe(fixture.dataset.manifest.skillCount);
    expect(rows.flatMap(skill => skill.files).length).toBe(fixture.dataset.manifest.totalFiles);
    expect(fixture.metrics.queries.filter(query => /SELECT.*skill_file_entity/i.test(query)).length).toBe(Math.ceil(ids.length / 500));
    expect(await fixture.repository.findByIds([])).toEqual([]);
    expect(await fixture.repository.findByIds(['00000000-0000-4000-a000-000000000000'])).toEqual([]);
  } finally { await fixture.db.destroy(); }
});

it('D02 combines project/global/readOnly scopes without changing the full-package contract', async () => {
  const fixture = await createDataFixture(root('scope-matrix'));
  try {
    const target = fixture.dataset.skills[1];
    await fixture.db.query('UPDATE skill_entity SET originCapabilityId=? WHERE id=?', ['fixture-capability', target.id]);
    const query = async (options: Record<string, unknown>) => { const [rows,error] = await fixture.querySkills.execute(options); if(error || !rows) throw error ?? new Error('missing rows');return rows; };
    expect((await query({projectId:fixture.projectId})).length).toBe(10);
    expect((await query({projectId:fixture.projectId, includeGlobal:false})).length).toBe(5);
    const writable = await query({projectId:fixture.projectId, includeReadOnly:false});
    expect(writable.length).toBe(4); expect(writable.every(skill => skill.originProjectId===fixture.projectId && !skill.originCapabilityId && skill.files.length>0)).toBe(true);
    expect((await query({includeGlobal:false})).length).toBe(5);
    await fixture.db.query('UPDATE skill_entity SET originProjectId=? WHERE id=?',['',fixture.dataset.skills[0].id]);
    await fixture.db.query('UPDATE skill_entity SET originCapabilityId=? WHERE id=?',['',fixture.dataset.skills[3].id]);
    expect((await query({projectId:fixture.projectId})).length).toBe(10);
    expect((await query({includeGlobal:false})).length).toBe(5);
    expect((await query({projectId:fixture.projectId,includeReadOnly:false})).length).toBe(4);
    expect((await query({projectId:'00000000-0000-4000-a000-000000000000',includeGlobal:false}))).toEqual([]);
  } finally { await fixture.db.destroy(); }
});

it('D04 no-op suppression preserves external Markdown updates, outbox acknowledgement and single flight', async () => {
  const fixture = await createDataFixture(root('memory-convergence'));
  try {
    const { NativeMemoryStoreService } = await import('../../../../../src/server/lilka/memories/domain/services/native-memory-store.service');
    const { NativeMemoryProjectionService } = await import('../../../../../src/server/lilka/memories/domain/services/native-memory-projection.service');
    const { NativeMemoryMigrationService } = await import('../../../../../src/server/lilka/memories/domain/services/native-memory-migration.service');
    const { NativeMemorySyncWorker } = await import('../../../../../src/server/lilka/memories/domain/services/native-memory-sync-worker.service');
    const { readFile,writeFile } = await import('node:fs/promises');
    const store = new NativeMemoryStoreService(fixture.db); await store.initialize();
    const projection = new NativeMemoryProjectionService(store); const migration = new NativeMemoryMigrationService(store,projection);
    const input:any={backend:'operational',scope:{type:'user',id:'candidate-convergence'}};
    await store.write(input,{path:'facts/known.md',body:'before',expectedRevision:0}); await migration.migrate(input);
    const worker = new NativeMemorySyncWorker(store,projection,migration);
    let calls=0;const real=projection.reconcile.bind(projection);projection.reconcile=(...args)=>{calls++;return real(...args);};
    fixture.metrics.reset();await Promise.all([worker.tick(),worker.tick(),worker.tick()]);expect(calls).toBe(1);expect(fixture.metrics.summary().writes).toBe(0);
    const file=path.join((await projection.root(input))!,'facts/known.md');await writeFile(file,(await readFile(file,'utf8'))+'\\nexternal update');
    await worker.tick();expect((await store.read(input,'facts/known.md'))?.body).toContain('external update');
    const current=(await store.read(input,'facts/known.md'))!;await store.write(input,{path:'facts/known.md',body:'database update',expectedRevision:current.revision});
    await worker.tick();expect(await readFile(file,'utf8')).toContain('database update');
    expect((await fixture.db.query('SELECT COUNT(*) count FROM native_memory_outbox'))[0].count).toBe(0);
    fixture.metrics.reset();await worker.tick();expect(fixture.metrics.summary().writes).toBe(0);await worker.onModuleDestroy();
  } finally { await fixture.db.destroy(); }
});
`;
  await writeFile(path.join(candidateRoot, file), after);
  return { file, before, after, beforeSha256: createHash('sha256').update(before).digest('hex') };
}

/** Optional D03: content revision + stat/ctime manifest, always fall back to full validation on doubt. */
export async function prepareD03Candidate({ candidateRoot, repoRoot }) {
  const file = 'src/server/lilka/skills/outbound/adapters/skill-filesystem.adapter.ts';
  const before = await readFile(path.join(repoRoot, file), 'utf8');
  let after = before
    .replace(
      "import { AsyncLocalStorage } from 'node:async_hooks';",
      "import { AsyncLocalStorage } from 'node:async_hooks';\nimport { createHash, randomUUID } from 'node:crypto';",
    )
    .replace(
      "import { resolveSkillStorageRoot } from '../../domain/services/skill-storage-root';",
      "import { resolveSkillStorageRoot } from '../../domain/services/skill-storage-root';\nimport { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';",
    );
  after = replaceOnce(
    after,
    `        const existing = await this.readSkillDirectory(next);
        const expected = new Map(files.map((file) => [file.path, file.content]));
        if (existing.length === files.length && existing.every((file) => expected.get(file.path) === file.content)) return commit();`,
    `        if (await this.reuseMaterialization(next, files)) return commit();
        const existing = await this.readSkillDirectory(next);
        const expected = new Map(files.map((file) => [file.path, file.content]));
        if (existing.length === files.length && existing.every((file) => expected.get(file.path) === file.content)) {
          const result = await commit();
          await this.recordMaterialization(next, files);
          return result;
        }`,
    file,
  );
  after = after.replace(
    '      committed = true;\n      return result;',
    `      committed = true;
      if (next) await this.recordMaterialization(next, files);
      if (previous && previous !== next) await fs.promises.rm(this.materializationPath(previous), { force: true }).catch(() => undefined);
      return result;`,
  );
  const methods = `
  private materializationPath(directory: string): string {
    return path.join(resolveLilkaDataDirectory(), 'skill-materialization-cache', createHash('sha256').update(directory).digest('hex') + '.json');
  }

  private materializationRevision(files: { path: string; content: string }[]): string {
    return createHash('sha256').update(JSON.stringify([...files].sort((a,b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0))).digest('hex');
  }

  private async materializationStats(directory: string): Promise<string> {
    const entries: Array<{ path: string; size: string; ctime: string; mtime: string; inode: string }> = [];
    const visit = async (relative: string) => {
      const current = relative ? path.join(directory, relative) : directory;
      const root = await fs.promises.lstat(current);
      if (!root.isDirectory() || root.isSymbolicLink()) throw new Error('Skill directory cannot be a symbolic link');
      for (const item of await fs.promises.readdir(current, {withFileTypes:true})) {
        const relativePath = relative ? relative + '/' + item.name : item.name;
        if (SkillFilePathPolicy.isSystemFilePath(relativePath)) continue;
        if (item.isSymbolicLink()) throw new Error('Skill files cannot be symbolic links');
        if (item.isDirectory()) await visit(relativePath);
        else {
          const stat = await fs.promises.lstat(path.join(directory, relativePath), {bigint:true});
          if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Skill entry must be a regular file');
          entries.push({ path: relativePath, size: String(stat.size), ctime: String(stat.ctimeNs), mtime: String(stat.mtimeNs), inode: String(stat.ino) });
        }
      }
    };
    await visit('');
    return JSON.stringify(entries.sort((a,b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  }

  private async reuseMaterialization(directory: string, files: {path:string;content:string}[]): Promise<boolean> {
    try {
      const cache = this.materializationPath(directory);
      if ((await fs.promises.lstat(path.dirname(cache))).isSymbolicLink() || (await fs.promises.lstat(cache)).isSymbolicLink()) return false;
      const state = JSON.parse(await fs.promises.readFile(cache, 'utf8'));
      if (state.version !== 1 || state.revision !== this.materializationRevision(files)) return false;
      return state.stats === await this.materializationStats(directory);
    } catch { return false; }
  }

  private async recordMaterialization(directory: string, files: {path:string;content:string}[]): Promise<void> {
    // A cache failure cannot change an already committed filesystem/database result.
    const cache = this.materializationPath(directory);
    let temporary: string | undefined;
    try {
      const before = await this.materializationStats(directory);
      const existing = await this.readSkillDirectory(directory);
      const expected = new Map(files.map(file => [file.path, file.content]));
      if (existing.length !== files.length || !existing.every(file => expected.get(file.path) === file.content)) return;
      const stats = await this.materializationStats(directory);
      if (before !== stats) return;
      await fs.promises.mkdir(path.dirname(cache), {recursive:true});
      if ((await fs.promises.lstat(path.dirname(cache))).isSymbolicLink()) return;
      temporary = cache + '.' + randomUUID() + '.tmp';
      await fs.promises.writeFile(temporary, JSON.stringify({version:1,revision:this.materializationRevision(files),stats}), {flag:'wx',mode:0o600});
      await fs.promises.rename(temporary, cache);
    } catch { this.logger.warn('Skill materialization cache unavailable; next sync will verify the full package'); }
    finally { if(temporary) await fs.promises.rm(temporary,{force:true}).catch(() => undefined); }
  }

`;
  after = after.replace('  private async exists(target: string): Promise<boolean> {', `${methods}  private async exists(target: string): Promise<boolean> {`);
  await writeFile(path.join(candidateRoot, file), after);
  return { file, before, after, beforeSha256: createHash('sha256').update(before).digest('hex') };
}

export async function prepareD03Tests({ candidateRoot }) {
  const file = 'test/harness/desktop/scenarios/backend/data-regressions.test.ts';
  let after = await readFile(path.join(candidateRoot, file), 'utf8');
  after = after
    .replace(
      'baseline D03 reproduces full file-content comparisons on unchanged warm bootstrap',
      'D03 skips package content reads when durable revision and metadata are unchanged',
    )
    .replace('expect(result.bootstrap.comparedFiles).toBe(result.bootstrap.files);', 'expect(result.bootstrap.comparedFiles).toBe(0);');
  after += `

it('D03 persistent marker survives adapter recreation and repairs missing/changed/corrupt files', async () => {
  const { SkillFilesystemAdapter } = await import('../../../../../src/server/lilka/skills/outbound/adapters/skill-filesystem.adapter');
  const { resolveSkillStorageRoot } = await import('../../../../../src/server/lilka/skills/domain/services/skill-storage-root');
  const { readFile,writeFile,rm,stat,utimes } = await import('node:fs/promises');
  const logger:any={info(){},warn(){},debug(){},error(){}};
  const files=[{path:'SKILL.md',content:'# Valid fixture package\\n'},{path:'references/note.md',content:'known reference'}];
  const first=new SkillFilesystemAdapter(logger);await first.syncSkillToFilesystem('d03-fixture',files,{reuseIdentical:true});
  const recreated=new SkillFilesystemAdapter(logger);let reads=0;const real=recreated.readSkillDirectory.bind(recreated);recreated.readSkillDirectory=async(...args)=>{reads++;return real(...args);};
  await recreated.syncSkillToFilesystem('d03-fixture',files,{reuseIdentical:true});expect(reads).toBe(0);
  const directory=path.join(resolveSkillStorageRoot(),'d03-fixture'); const target=path.join(directory,'references/note.md');
  const previous=await stat(target);await writeFile(target,'X'.repeat(Buffer.byteLength(files[1].content)));await utimes(target,previous.atime,previous.mtime);expect((await stat(target)).size).toBe(previous.size);
  await recreated.syncSkillToFilesystem('d03-fixture',files,{reuseIdentical:true});expect(await readFile(target,'utf8')).toBe('known reference');
  await rm(target);await recreated.syncSkillToFilesystem('d03-fixture',files,{reuseIdentical:true});expect(await readFile(target,'utf8')).toBe('known reference');
  const changed=[files[0],{path:'references/note.md',content:'new database revision'}];await recreated.syncSkillToFilesystem('d03-fixture',changed,{reuseIdentical:true});expect(await readFile(target,'utf8')).toBe('new database revision');
  await writeFile(path.join(directory,'extra.md'),'unexpected');await recreated.syncSkillToFilesystem('d03-fixture',changed,{reuseIdentical:true});expect(await Bun.file(path.join(directory,'extra.md')).exists()).toBe(false);
  await recreated.removeSkillDirectory('d03-fixture');expect(await Bun.file(target).exists()).toBe(false);
});

it('nested serialized writer/transaction and parallel queue complete without deadlock', async () => {
  const fixture=await createDataFixture(root('nested-coordinator'));
  try {
    const {serializeDataSourceWrite,runSerializedTransaction}=await import('../../../../../src/server/shared/helpers/sqlite-write-coordinator.helper');
    const order:string[]=[];
    await Promise.all([
      serializeDataSourceWrite(fixture.db,()=>runSerializedTransaction(fixture.db,async manager=>{order.push('outer');await serializeDataSourceWrite(fixture.db,()=>runSerializedTransaction(fixture.db,async nested=>{expect(nested).toBe(manager);await nested.query('SELECT 1');order.push('inner');}));})),
      serializeDataSourceWrite(fixture.db,async()=>{await fixture.db.query('SELECT 1');order.push('next');}),
    ]);
    expect(order).toEqual(['outer','inner','next']);
  }finally{await fixture.db.destroy();}
});
`;
  await writeFile(path.join(candidateRoot, file), after);
}
