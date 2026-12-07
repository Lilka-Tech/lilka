import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { ConversationOrphanPrefixRecoveryService } from '@/server/lilka/messages/domain/services/conversation-orphan-prefix-recovery.service';
import { JournalTranscriptSourceService } from '@/server/lilka/messages/domain/services/journal-transcript-source.service';
import { preflightMessageJournalReference } from '@/server/lilka/messages/domain/services/message-journal-reference.service';
import { ExecutionJournalService } from '@/server/lilka/messages/journal/application/services/execution-journal.service';
import { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { ResponsePartBatchEntity } from '@/server/lilka/messages/journal/domain/entities/response-part-batch.entity';
import { TraceRedactionService } from '@/server/lilka/messages/journal/domain/services/trace-redaction.service';
import { streamResourceSnapshot } from '@/server/shared/helpers/http/stream-resource-budget';
import { createJournalReferenceFixture } from '../../fixtures/datasets/journal-reference';
import { nativePressureOutput } from '../acp-native-pressure-payload.mjs';

async function fixture(mode: 'raw' | 'legacy' | 'mixed' | 'corrupt' = 'raw') {
  const parts = [
    { type: 'text-delta', text: 'RAW_CONFIRMED_PREFIX' },
    ...Array.from({ length: 64 }, (_, index) => ({ type: 'tool-result', toolCallId: `owned-${index}`, output: nativePressureOutput(index) })),
  ];
  const redactedParts = parts.map((part) => (part.type === 'text-delta' ? { ...part, text: 'LEGACY_REDACTED_PREFIX' } : { ...part, output: '[redacted]' }));
  const f = await createJournalReferenceFixture({ parts, redactedParts, journalEntities: true });
  try {
    await f.db.query(
      'CREATE TABLE conversation_generation_run_entity(id TEXT PRIMARY KEY,conversationId TEXT,status TEXT,error TEXT,errorCode TEXT,canResend INTEGER,startedAt TEXT,completedAt TEXT)',
    );
    await f.db.query('CREATE TABLE project_entity(id TEXT PRIMARY KEY,ownerId TEXT)');
    await f.db.query('INSERT INTO project_entity VALUES(?,?)', [f.projectId, f.principalId]);
    await f.db.query("INSERT INTO conversation_generation_run_entity(id,conversationId,status,startedAt) VALUES(?,?,'running','2026-10-21T00:00:00.000Z')", [
      f.generationRunId,
      f.conversationId,
    ]);
    await f.db.query('DELETE FROM message_entity WHERE id=?', [f.messageId]);
    await f.db.query(
      "INSERT INTO message_entity(id,role,content,conversationId,generationRunId,actorUserId,lifecycleStatus,createdAt) VALUES(?,'user',?,?,?,?, 'completed','2026-10-21T00:00:00.000Z')",
      [randomUUID(), JSON.stringify('fixture prompt'), f.conversationId, f.generationRunId, f.principalId],
    );
    await f.db.query("UPDATE execution_trace_entity SET status='running'");
    await f.db.query("UPDATE execution_model_call_entity SET status='streaming'");
    if (mode === 'legacy') await f.db.query('UPDATE response_part_batch_entity SET canonicalBody=NULL,canonicalDigest=NULL,canonicalByteLength=NULL');
    if (mode === 'mixed')
      await f.db.query('UPDATE response_part_batch_entity SET canonicalBody=NULL,canonicalDigest=NULL,canonicalByteLength=NULL WHERE id=?', [f.batches[0].id]);
    if (mode === 'corrupt') await f.db.query("UPDATE response_part_batch_entity SET canonicalDigest='wrong'");
    const journal = new ExecutionJournalService(
      f.db.getRepository(ExecutionModelCallEntity),
      f.db.getRepository(ResponsePartBatchEntity),
      {} as any,
      new TraceRedactionService(),
      f.db,
    );
    const source = new JournalTranscriptSourceService(f.db, journal);
    return { ...f, service: new ConversationOrphanPrefixRecoveryService(f.db, source) };
  } catch (error) {
    await f.close();
    throw error;
  }
}
test('boot RAW capture persists one stable referenced assistant and abandoned calls without redispatch', async () => {
  const f = await fixture();
  const before = streamResourceSnapshot().aggregate.usedBytes;
  try {
    const recovered = await f.service.recover(f.generationRunId!);
    const [message] = await f.db.query("SELECT * FROM message_entity WHERE role='assistant'");
    expect(message.id).toBe(recovered.messageId);
    expect(JSON.parse(message.content)).toBe('RAW_CONFIRMED_PREFIX');
    expect(JSON.parse(message.streamParts)).toEqual([{ ...f.source, throughSequence: f.batches.length }]);
    expect(message.executionId).toBe(f.executionId);
    expect(message.modelCallId).toBe(f.callId);
    expect(message.lifecycleStatus).toBe('failed');
    expect(
      (await preflightMessageJournalReference(f.db.manager, { messageId: message.id, conversationId: f.conversationId, principalId: f.principalId })).parts,
    ).toBe(65);
    expect((await f.db.query('SELECT status FROM execution_model_call_entity'))[0].status).toBe('abandoned');
    expect((await f.db.query('SELECT status FROM conversation_generation_run_entity'))[0].status).toBe('error');
    expect(await f.service.recover(f.generationRunId!)).toEqual(recovered);
    expect((await f.db.query("SELECT count(*) n FROM message_entity WHERE role='assistant'"))[0].n).toBe(1);
    expect((await f.db.query('SELECT count(*) n FROM execution_model_call_entity'))[0].n).toBe(1);
    expect(streamResourceSnapshot().aggregate.usedBytes).toBe(before);
  } finally {
    await f.close();
  }
});
test('all-old journal preserves explicitly marked legacy-redacted inline recovery, never emits RAW reference', async () => {
  const f = await fixture('legacy');
  try {
    await f.service.recover(f.generationRunId!);
    const [message] = await f.db.query("SELECT * FROM message_entity WHERE role='assistant'");
    expect(JSON.parse(message.content)).toBe('LEGACY_REDACTED_PREFIX');
    expect(JSON.parse(message.streamParts).some((part: any) => part.type === 'journal-transcript-reference')).toBe(false);
    expect(JSON.parse(message.providerMetadata)).toEqual({ journalRecoveryRepresentation: 'legacy-redacted-recovery' });
    expect((await f.db.query('SELECT count(*) n FROM execution_model_call_entity'))[0].n).toBe(1);
  } finally {
    await f.close();
  }
});
for (const mode of ['mixed', 'corrupt'] as const)
  test(`boot ${mode} canonical source rejects without redacted downgrade, fabricated terminal or dispatch`, async () => {
    const f = await fixture(mode);
    try {
      await expect(f.service.recover(f.generationRunId!)).rejects.toThrow(mode === 'mixed' ? 'MIXED_CANONICAL' : 'PREFIX_UNAVAILABLE');
      expect((await f.db.query("SELECT count(*) n FROM message_entity WHERE role='assistant'"))[0].n).toBe(0);
      expect((await f.db.query('SELECT status FROM conversation_generation_run_entity'))[0].status).toBe('running');
      expect((await f.db.query('SELECT count(*) n FROM execution_model_call_entity'))[0].n).toBe(1);
      expect((await f.db.query('SELECT count(*) n FROM response_part_batch_entity'))[0].n).toBe(f.batches.length);
    } finally {
      await f.close();
    }
  });
