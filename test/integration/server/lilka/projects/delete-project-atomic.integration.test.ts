import { afterEach, expect, it } from 'bun:test';
import { DataSource, EntitySchema } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { DeleteProjectUseCase } from '@/server/lilka/projects/domain/use-cases/delete-project.use-case';
import { ProjectRepositoryAdapter } from '@/server/lilka/projects/outbound/adapters/project.repository.adapter';

let db: DataSource;
afterEach(async () => {
  if (db?.isInitialized) await db.destroy();
});
const cleanupTables = [
  'custom_tool_execution_trace',
  'custom_tool_approval',
  'custom_tool_mcp_binding',
  'custom_tool_secret',
  'custom_tool_revision',
  'custom_tool_pack',
  'tools',
];
async function fixture(ownedResources = false) {
  const owned = ['agent_entity', 'agency_entity', 'recording_entity', 'trigger_entity'].map(
    (tableName) =>
      new EntitySchema({
        name: tableName,
        tableName,
        columns: {
          id: { type: String, primary: true },
          name: { type: String },
          [tableName === 'agent_entity' ? 'scopeProjectId' : 'projectId']: { type: String },
        },
      }),
  );
  const localMetadata = ['project_sync_mapping_entity', 'harness_projection_state', 'project_workspace_revision_set_entity'].map(
    (tableName) =>
      new EntitySchema({
        name: tableName,
        tableName,
        columns: { id: { type: String, primary: true }, projectId: { type: String } },
      }),
  );
  localMetadata.push(
    new EntitySchema({
      name: 'project_workspace_revision_entity',
      tableName: 'project_workspace_revision_entity',
      columns: { id: { type: String, primary: true }, revisionSetId: { type: String } },
    }) as any,
  );
  db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [ProjectEntity, ...localMetadata, ...(ownedResources ? owned : [])],
    synchronize: true,
  }).initialize();
  const projects = db.getRepository(ProjectEntity);
  const a = await projects.save({ name: 'Delete A', localFolderPath: '/tmp/review-a' });
  const b = await projects.save({ name: 'Keep B', localFolderPath: '/tmp/review-b' });
  await db.query('CREATE TABLE conversation_entity(id varchar PRIMARY KEY, projectId varchar, content text)');
  await db.query('INSERT INTO conversation_entity VALUES (?, ?, ?), (?, ?, ?)', ['a-chat', a.id, 'history A', 'b-chat', b.id, 'history B']);
  for (const table of cleanupTables) {
    await db.query(`CREATE TABLE ${table}(id varchar PRIMARY KEY, projectId varchar NOT NULL)`);
    await db.query(`INSERT INTO ${table} VALUES (?, ?), (?, ?)`, ['a', a.id, 'b', b.id]);
  }
  for (const table of ['project_sync_mapping_entity', 'harness_projection_state', 'project_workspace_revision_set_entity'])
    await db.query(`INSERT INTO ${table} VALUES (?, ?), (?, ?)`, ['a', a.id, 'b', b.id]);
  await db.query('INSERT INTO project_workspace_revision_entity VALUES (?, ?), (?, ?)', ['a-revision', 'a', 'b-revision', 'b']);
  const logger = { setContext() {}, info() {}, warn() {}, error() {}, debug() {}, trace() {} } as never;
  const repository = new ProjectRepositoryAdapter(logger, projects);
  return { a, b, useCase: new DeleteProjectUseCase(logger, repository, db) };
}

it('preserves conversations, removes only the deleted project tools and leaves the other project intact', async () => {
  const { a, b, useCase } = await fixture();
  await useCase.execute(a.id);
  expect(await db.getRepository(ProjectEntity).findOneBy({ id: a.id })).toBeNull();
  expect(await db.getRepository(ProjectEntity).findOneBy({ id: b.id })).not.toBeNull();
  expect(await db.query('SELECT * FROM conversation_entity ORDER BY id')).toEqual([
    { id: 'a-chat', projectId: null, content: 'history A' },
    { id: 'b-chat', projectId: b.id, content: 'history B' },
  ]);
  for (const table of cleanupTables) expect(await db.query(`SELECT * FROM ${table}`)).toEqual([{ id: 'b', projectId: b.id }]);
  for (const table of ['project_sync_mapping_entity', 'harness_projection_state', 'project_workspace_revision_set_entity'])
    expect(await db.query(`SELECT * FROM ${table}`)).toEqual([{ id: 'b', projectId: b.id }]);
  expect(await db.query('SELECT * FROM project_workspace_revision_entity')).toEqual([{ id: 'b-revision', revisionSetId: 'b' }]);
});

it('blocks each owned resource before detaching conversations or deleting anything, naming the dependency', async () => {
  const { a, b, useCase } = await fixture(true);
  for (const table of ['agent_entity', 'agency_entity', 'recording_entity', 'trigger_entity']) {
    const column = table === 'agent_entity' ? 'scopeProjectId' : 'projectId';
    await db.query(`INSERT INTO ${table}(id,name,${column}) VALUES (?, ?, ?), (?, ?, ?)`, ['owned', 'Preserve owned', a.id, 'foreign', 'Other project', b.id]);
    await expect(useCase.execute(a.id)).rejects.toThrow('Preserve owned (owned)');
    expect(await db.getRepository(ProjectEntity).count()).toBe(2);
    expect(await db.query("SELECT projectId FROM conversation_entity WHERE id='a-chat'")).toEqual([{ projectId: a.id }]);
    expect(await db.query(`SELECT COUNT(*) AS count FROM ${table}`)).toEqual([{ count: 2 }]);
    await db.query(`DELETE FROM ${table} WHERE id='owned'`);
  }
  await useCase.execute(a.id);
  expect(await db.getRepository(ProjectEntity).findOneBy({ id: a.id })).toBeNull();
  for (const table of ['agent_entity', 'agency_entity', 'recording_entity', 'trigger_entity'])
    expect(await db.query(`SELECT id FROM ${table}`)).toEqual([{ id: 'foreign' }]);
});

it('rolls back conversation detachment and every custom tool cleanup when the final project deletion fails', async () => {
  const { a, useCase } = await fixture();
  await db.query("CREATE TRIGGER reject_project_delete BEFORE DELETE ON project_entity BEGIN SELECT RAISE(ABORT, 'injected late delete failure'); END");
  await expect(useCase.execute(a.id)).rejects.toThrow('injected late delete failure');
  expect(await db.getRepository(ProjectEntity).count()).toBe(2);
  expect(await db.query("SELECT projectId FROM conversation_entity WHERE id='a-chat'")).toEqual([{ projectId: a.id }]);
  for (const table of cleanupTables) expect(await db.query(`SELECT COUNT(*) AS count FROM ${table}`)).toEqual([{ count: 2 }]);
  for (const table of ['project_sync_mapping_entity', 'harness_projection_state', 'project_workspace_revision_set_entity', 'project_workspace_revision_entity'])
    expect(await db.query(`SELECT COUNT(*) AS count FROM ${table}`)).toEqual([{ count: 2 }]);
});
