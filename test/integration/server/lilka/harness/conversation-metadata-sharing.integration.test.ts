import { afterEach, beforeEach, describe, expect, it, setSystemTime, spyOn } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ConversationRepositoryAdapter } from '@/server/lilka/conversations/outbound/adapters/conversation.repository.adapter';
import {
  CONVERSATION_PORTABLE_METADATA_MIGRATION_ID,
  ConversationPortableMetadataMigrationSeed,
} from '@/server/lilka/conversations/outbound/seed/conversation-portable-metadata-migration.seed';
import { PortableDatabaseHistoryImporter } from '@/server/lilka/harness/history/portable-database-history-importer.service';
import { PortableDatabaseHistoryProjector } from '@/server/lilka/harness/history/portable-database-history-projector.service';
import { PortableHistoryProjectionService } from '@/server/lilka/harness/history/portable-history-projection.service';
import { PortableHistorySanitizer } from '@/server/lilka/harness/history/portable-history-sanitizer.service';
import { PortableJournalService } from '@/server/lilka/harness/history/portable-journal.service';
import { SessionContextService } from '@/server/lilka/system-behaviors/application/services/session-context.service';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';
import { createPinoLoggerMock } from '../../../../utils/logger.mock';

// Actual TypeORM entities, SQLite update semantics and portable projection/import.
// Wall-clock is frozen to exercise successive writes inside one millisecond without sleeps.
describe('conversation metadata revisions across installations', () => {
  let a: DataSource;
  let b: DataSource;
  let directory: string;
  let root: string;
  const projectA = randomUUID();
  const projectB = randomUUID();
  const initialTime = new Date('2030-01-01T12:00:00.123Z');
  const logger = createPinoLoggerMock();
  let journals: PortableJournalService;
  let projection: PortableHistoryProjectionService;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'lilka-conversation-metadata-'));
    root = join(directory, 'shared');
    await mkdir(root);
    await writeFile(join(root, 'lilka.json'), JSON.stringify({ project: { id: 'shared-metadata-project' } }));
    [a, b] = await Promise.all([createLilkaSqliteDataSource().initialize(), createLilkaSqliteDataSource().initialize()]);
    const sanitizer = new PortableHistorySanitizer();
    journals = new PortableJournalService(sanitizer);
    projection = new PortableHistoryProjectionService(journals, sanitizer);
    setSystemTime(initialTime);
  });
  afterEach(async () => {
    setSystemTime();
    await Promise.all([a?.destroy(), b?.destroy()]);
    await rm(directory, { recursive: true, force: true });
  });
  const adapter = (db: DataSource) => new ConversationRepositoryAdapter(db.getRepository(ConversationEntity), logger);
  const project = (db: DataSource, projectId: string) => new PortableDatabaseHistoryProjector(db, projection).projectProject(root, projectId);
  const load = (db: DataSource, projectId: string) =>
    new PortableDatabaseHistoryImporter(db, journals).importProject(root, join(directory, projectId), projectId);
  async function sharedConversation() {
    const conversation = await adapter(a).createConversation({
      title: 'Original title',
      kind: ConversationKind.AGENT,
      projectId: projectA as never,
      createdAt: initialTime,
      updatedAt: initialTime,
    });
    await project(a, projectA);
    await load(b, projectB);
    return conversation.id;
  }

  it('replicates same-millisecond title/archive edits even when archive clears private session context', async () => {
    const id = await sharedConversation();
    const edited = await adapter(b).updateConversation(id, { title: 'Renamed by B', archived: true });
    expect(edited.updatedAt.getTime()).toBe(initialTime.getTime() + 1);
    await new SessionContextService(logger, b.getRepository(ConversationEntity)).clear(id);
    await project(b, projectB);
    await load(a, projectA);
    expect(await adapter(a).findConversationById(id)).toMatchObject({ title: 'Renamed by B', archived: true });
  });

  it('private activity on an older replica cannot overwrite a newer public title', async () => {
    const id = await sharedConversation();
    setSystemTime(new Date('2030-01-01T12:00:00.400Z'));
    await adapter(a).updateConversation(id, { title: 'Public title from A', updatedAt: new Date() });
    await project(a, projectA);
    // B has not imported the rename. A generation touch is local activity, not a metadata edit.
    setSystemTime(new Date('2030-01-01T12:00:00.500Z'));
    await adapter(b).updateConversation(id, { updatedAt: new Date() });
    await project(b, projectB);
    await load(a, projectA);
    await load(b, projectB);
    expect(await adapter(a).findConversationById(id)).toMatchObject({ title: 'Public title from A' });
    expect(await adapter(b).findConversationById(id)).toMatchObject({
      title: 'Public title from A',
      updatedAt: new Date('2030-01-01T12:00:00.500Z'),
      portableMetadataUpdatedAt: new Date('2030-01-01T12:00:00.400Z'),
    });
  });

  it('orders concurrent local edits monotonically even when the clock does not advance', async () => {
    const id = await sharedConversation();
    await Promise.all([adapter(b).updateConversation(id, { title: 'Concurrent title' }), adapter(b).updateConversation(id, { archived: true })]);
    expect(await adapter(b).findConversationById(id)).toMatchObject({
      title: 'Concurrent title',
      archived: true,
      updatedAt: new Date(initialTime.getTime() + 2),
      portableMetadataUpdatedAt: new Date(initialTime.getTime() + 2),
    });
    await project(b, projectB);
    await load(a, projectA);
    expect(await adapter(a).findConversationById(id)).toMatchObject({ title: 'Concurrent title', archived: true });
  });

  it.each([0, 100])('rejects concurrent public edits separated by %i milliseconds and accepts explicit reviewed resolution', async (offset) => {
    const id = await sharedConversation();
    const editedA = await adapter(a).updateConversation(id, { title: 'Title from A' });
    setSystemTime(new Date(initialTime.getTime() + offset));
    const editedB = await adapter(b).updateConversation(id, { title: 'Title from B' });
    if (offset) expect(editedB.portableMetadataUpdatedAt!.getTime()).toBeGreaterThan(editedA.portableMetadataUpdatedAt!.getTime());
    else expect(editedB.portableMetadataUpdatedAt).toEqual(editedA.portableMetadataUpdatedAt);
    await project(a, projectA);
    await expect(load(b, projectB)).rejects.toThrow(/metadata conflict/i);
    await expect(project(b, projectB)).rejects.toThrow(/metadata conflict/i);
    expect(await adapter(a).findConversationById(id)).toMatchObject({ title: 'Title from A' });
    expect(await adapter(b).findConversationById(id)).toMatchObject({ title: 'Title from B' });
    await adapter(a).updateConversation(id, { title: 'Reviewed title' });
    await adapter(b).updateConversation(id, { title: 'Reviewed title' });
    await project(a, projectA);
    await project(b, projectB);
    await load(a, projectA);
    await load(b, projectB);
    for (const db of [a, b])
      expect(await adapter(db).findConversationById(id)).toMatchObject({
        title: 'Reviewed title',
        portableMetadataDirty: false,
        portableMetadataConflictDigest: null,
      });
  });

  it('migrates legacy revisions from their own timestamp exactly once without publishing restart time', async () => {
    const legacy = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      await legacy.query('CREATE TABLE conversation_entity (id TEXT PRIMARY KEY, updatedAt datetime)');
      await legacy.query('INSERT INTO conversation_entity VALUES (?, ?)', ['legacy', '2020-01-01 12:00:00.321']);
      const migration = new ConversationPortableMetadataMigrationSeed(legacy);
      await migration.onModuleInit();
      expect(await legacy.query('SELECT portableMetadataUpdatedAt FROM conversation_entity')).toEqual([
        { portableMetadataUpdatedAt: '2020-01-01 12:00:00.321' },
      ]);
      await legacy.query('UPDATE conversation_entity SET updatedAt = ?', ['2029-12-31 12:00:00.999']);
      await migration.onModuleInit();
      expect(await legacy.query('SELECT portableMetadataUpdatedAt FROM conversation_entity')).toEqual([
        { portableMetadataUpdatedAt: '2020-01-01 12:00:00.321' },
      ]);
    } finally {
      await legacy.destroy();
    }
  });

  it('repairs a previously marked partial migration without replacing historical revisions', async () => {
    const legacy = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      await legacy.query('CREATE TABLE conversation_entity (id TEXT PRIMARY KEY, updatedAt datetime, portableMetadataUpdatedAt datetime)');
      await legacy.query('INSERT INTO conversation_entity VALUES (?, ?, ?)', ['partial', '2029-12-31 12:00:00.999', '2020-01-01 12:00:00.321']);
      await legacy.query('CREATE TABLE lilka_schema_migration (id varchar PRIMARY KEY, appliedAt datetime, metadata text)');
      await legacy.query('INSERT INTO lilka_schema_migration (id, appliedAt) VALUES (?, CURRENT_TIMESTAMP)', [CONVERSATION_PORTABLE_METADATA_MIGRATION_ID]);
      await new ConversationPortableMetadataMigrationSeed(legacy).onModuleInit();
      expect(
        await legacy.query(
          'SELECT portableMetadataUpdatedAt, portableMetadataBaselineDigest, portableMetadataDirty, portableMetadataConflictDigest FROM conversation_entity',
        ),
      ).toEqual([
        {
          portableMetadataUpdatedAt: '2020-01-01 12:00:00.321',
          portableMetadataBaselineDigest: null,
          portableMetadataDirty: 0,
          portableMetadataConflictDigest: null,
        },
      ]);
    } finally {
      await legacy.destroy();
    }
  });

  it('does not treat an unrelated public edit as approval to replace a conflicting title', async () => {
    const id = await sharedConversation();
    await adapter(a).updateConversation(id, { title: 'Title from A' });
    await adapter(b).updateConversation(id, { title: 'Title from B' });
    await project(a, projectA);
    await expect(load(b, projectB)).rejects.toThrow(/metadata conflict/i);
    await adapter(b).updateConversation(id, { archived: true });
    await expect(project(b, projectB)).rejects.toThrow(/metadata conflict/i);
    await load(a, projectA);
    expect(await adapter(a).findConversationById(id)).toMatchObject({ title: 'Title from A', archived: false });
    expect(await adapter(b).findConversationById(id)).toMatchObject({ title: 'Title from B', archived: true, portableMetadataDirty: true });
  });

  it('acknowledges a published baseline without clearing a newer edit made while projection completes', async () => {
    const id = await sharedConversation();
    await adapter(a).updateConversation(id, { title: 'First edit' });
    const write = projection.writeConversationRevision.bind(projection);
    const publication = spyOn(projection, 'writeConversationRevision').mockImplementationOnce(async (...args) => {
      const digest = await write(...args);
      await adapter(a).updateConversation(id, { title: 'Second edit during publication' });
      return digest;
    });
    try {
      await project(a, projectA);
      expect(await adapter(a).findConversationById(id)).toMatchObject({ title: 'Second edit during publication', portableMetadataDirty: true });
    } finally {
      publication.mockRestore();
    }
    await project(a, projectA);
    await load(b, projectB);
    expect(await adapter(b).findConversationById(id)).toMatchObject({ title: 'Second edit during publication' });
  });

  it('does not write new acknowledgements on unchanged projection and import passes', async () => {
    await sharedConversation();
    const beforeA = (await a.query('SELECT total_changes() AS count'))[0].count;
    const beforeB = (await b.query('SELECT total_changes() AS count'))[0].count;
    await project(a, projectA);
    await load(b, projectB);
    await project(a, projectA);
    await load(b, projectB);
    expect((await a.query('SELECT total_changes() AS count'))[0].count).toBe(beforeA);
    expect((await b.query('SELECT total_changes() AS count'))[0].count).toBe(beforeB);
  });

  it('preserves divergent legacy metadata when no shared baseline has ever been acknowledged', async () => {
    const id = await sharedConversation();
    await a.query('UPDATE conversation_entity SET portableMetadataBaselineDigest = NULL WHERE id = ?', [id]);
    await adapter(b).updateConversation(id, { title: 'Peer title after legacy revision' });
    await project(b, projectB);
    await expect(load(a, projectA)).rejects.toThrow(/no acknowledged shared baseline/);
    expect(await adapter(a).findConversationById(id)).toMatchObject({ title: 'Original title' });
  });
});
