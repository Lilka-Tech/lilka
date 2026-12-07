import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { EntitySchema, getMetadataArgsStorage } from 'typeorm';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ConversationOrphanPrefixRecoveryService } from '@/server/lilka/messages/domain/services/conversation-orphan-prefix-recovery.service';
import { JournalTranscriptSourceService } from '@/server/lilka/messages/domain/services/journal-transcript-source.service';
import { ExecutionJournalService } from '@/server/lilka/messages/journal/application/services/execution-journal.service';
import { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { ResponsePartBatchEntity } from '@/server/lilka/messages/journal/domain/entities/response-part-batch.entity';
import { TraceRedactionService } from '@/server/lilka/messages/journal/domain/services/trace-redaction.service';
import { streamResourceSnapshot } from '@/server/shared/helpers/http/stream-resource-budget';
import { createJournalReferenceFixture } from '../../fixtures/datasets/journal-reference';
import { seedRawOrphanPressure } from '../../fixtures/datasets/raw-orphan-pressure.mjs';
import { createNativePressureJournalOracle } from '../acp-native-pressure.mjs';
import { visitNativePressureJournal } from '../acp-native-pressure-journal.mjs';
import { assertRawOrphanRecovered, readRawOrphanState } from '../raw-orphan-pressure.mjs';

test('stopped DB RAW2000x4096 has no assistant; actual recovery preserves all parts and stable identities on two boots', async () => {
  const messageSchema = new EntitySchema<MessageEntity>({
    name: 'MessageEntity',
    target: MessageEntity,
    tableName: 'message_entity',
    columns: Object.fromEntries(
      getMetadataArgsStorage()
        .columns.filter((c) => c.target === MessageEntity)
        .map((c) => [c.propertyName, { ...c.options, ...(c.mode === 'createDate' ? { createDate: true } : {}) }]),
    ) as any,
  });
  const f = await createJournalReferenceFixture({ journalEntities: true, messageSchema });
  const before = streamResourceSnapshot().aggregate.usedBytes;
  try {
    for (const table of ['response_part_batch_entity', 'trace_event_entity', 'execution_model_call_entity', 'execution_trace_entity', 'message_entity'])
      await f.db.query(`DELETE FROM ${table}`);
    const agentId = randomUUID();
    await f.db.query('ALTER TABLE conversation_entity ADD COLUMN targetId TEXT');
    await f.db.query('UPDATE conversation_entity SET targetId=?', [agentId]);
    await f.db.query('CREATE TABLE project_entity(id TEXT PRIMARY KEY,ownerId TEXT)');
    await f.db.query('INSERT INTO project_entity VALUES(?,?)', [f.projectId, f.principalId]);
    await f.db.query(
      'CREATE TABLE conversation_generation_run_entity(id TEXT PRIMARY KEY,conversationId TEXT,agentId TEXT,status TEXT,error TEXT,errorCode TEXT,canResend INTEGER,executorKind TEXT,startedAt TEXT,completedAt TEXT)',
    );
    const input = { conversationId: f.conversationId, projectId: f.projectId, agentId, principalId: f.principalId };
    await expect(seedRawOrphanPressure(f.db.options.database, { ...input, principalId: randomUUID() })).rejects.toThrow('PRINCIPAL');
    await f.db.destroy();
    const expected = await seedRawOrphanPressure(f.db.options.database, input);
    expect(expected.results).toBe(2000);
    expect(expected.resultUtf8Bytes).toBe(4096);
    expect(expected.parts).toBe(6003);
    expect(expected.batches).toBeGreaterThan(256);
    const initial = await readRawOrphanState(f.db.options.database, f.conversationId);
    expect(initial.assistant).toHaveLength(0);
    expect(initial.run[0].status).toBe('running');
    let baseline;
    for (let boot = 0; boot < 2; boot++) {
      await f.db.initialize();
      const journal = new ExecutionJournalService(
        f.db.getRepository(ExecutionModelCallEntity),
        f.db.getRepository(ResponsePartBatchEntity),
        {} as any,
        new TraceRedactionService(),
        f.db,
      );
      const service = new ConversationOrphanPrefixRecoveryService(f.db, new JournalTranscriptSourceService(f.db, journal));
      await service.recover(expected.generationRunId);
      const state = await readRawOrphanState(f.db.options.database, f.conversationId),
        ledger = await visitNativePressureJournal(f.db.options.database, f.conversationId, createNativePressureJournalOracle());
      expect(assertRawOrphanRecovered(expected, state, ledger)).toBe(true);
      if (baseline) expect(state).toEqual(baseline);
      else baseline = state;
      expect(ledger.canonicalBytes).toBeGreaterThan(8192000);
      expect(streamResourceSnapshot().aggregate.usedBytes).toBe(before);
      expect(() => assertRawOrphanRecovered({ ...expected, userId: randomUUID() }, state, ledger)).toThrow('IDENTITY');
      expect(() => assertRawOrphanRecovered(expected, { ...state, run: [{ ...state.run[0], canResend: 0 }] }, ledger)).toThrow('IDENTITY');
      expect(() => assertRawOrphanRecovered({ ...expected, callId: randomUUID() }, state, ledger)).toThrow('IDENTITY');
      expect(() => assertRawOrphanRecovered({ ...expected, partsSha256: 'wrong' }, state, ledger)).toThrow('TRANSCRIPT');
      expect(() => assertRawOrphanRecovered({ ...expected, ledgerSha256: 'wrong' }, state, ledger)).toThrow('TRANSCRIPT');
      await f.db.destroy();
    }
    await expect(seedRawOrphanPressure(f.db.options.database, input)).rejects.toThrow('FRESH_SCOPE');
  } finally {
    if (!f.db.isInitialized) await f.db.initialize();
    await f.close();
  }
}, 60000);
