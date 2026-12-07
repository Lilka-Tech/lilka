import { createHash, randomUUID } from 'node:crypto';
import { nativePressureOutput } from '../../scenarios/acp-native-pressure-payload.mjs';
import { seedJournalReferencePayload } from './journal-reference.ts';
export function rawOrphanPressureParts() {
  const parts = [
    { type: 'text-delta', text: 'PRESSURE_ACP_PREFIX' },
    { type: 'reasoning-delta', text: 'PRIVATE_PRESSURE_THINK_π🙂漢字' },
  ];
  for (let index = 0; index < 2000; index++) {
    const toolCallId = `pressure-native-${String(index).padStart(4, '0')}`;
    parts.push(
      { type: 'tool-call', toolCallId, toolName: 'private-native-read', input: { index } },
      { type: 'tool-call', toolCallId, toolName: 'private-native-read', input: { index } },
      { type: 'tool-result', toolCallId, toolName: 'private-native-read', output: nativePressureOutput(index) },
    );
  }
  parts.push({ type: 'text-delta', text: 'PRESSURE_ACP_FINAL' });
  return parts;
}
export function orphanAssistantId(runId) {
  const bytes = createHash('sha256')
    .update('lilka-orphan-prefix:' + runId)
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 15) | 0x50;
  bytes[8] = (bytes[8] & 63) | 0x80;
  const h = bytes.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
/** Only the stopped, already-private migrated DB; never opens or creates another DB. */
export async function seedRawOrphanPressure(databasePath, { conversationId, projectId, agentId, principalId }) {
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { create: false, readwrite: true });
  const generationRunId = randomUUID(),
    userId = randomUUID(),
    messageId = orphanAssistantId(generationRunId),
    parts = rawOrphanPressureParts();
  const hash = createHash('sha256');
  for (const { type, ...payload } of parts) hash.update(JSON.stringify({ ...payload, type }));
  const expected = { parts: parts.length, partsSha256: hash.digest('hex'), results: 2000, resultUtf8Bytes: 4096 };
  try {
    const c = db.query('SELECT projectId,targetId FROM conversation_entity WHERE id=?').get(conversationId);
    if (
      !c ||
      c.projectId !== projectId ||
      c.targetId !== agentId ||
      db.query('SELECT count(*) n FROM message_entity WHERE conversationId=?').get(conversationId).n
    )
      throw Error('RAW_ORPHAN_FRESH_SCOPE_REQUIRED');
    if (!db.query('SELECT 1 FROM project_entity WHERE id=? AND ownerId=?').get(projectId, principalId)) throw Error('RAW_ORPHAN_PRINCIPAL_REQUIRED');
    db.exec('BEGIN IMMEDIATE');
    try {
      db.query(
        "INSERT INTO conversation_generation_run_entity(id,conversationId,agentId,status,canResend,executorKind,startedAt) VALUES(?,?,?,'running',0,'generative',?)",
      ).run(generationRunId, conversationId, agentId, new Date().toISOString());
      db.query(
        "INSERT INTO message_entity(id,role,content,conversationId,generationRunId,actorUserId,lifecycleStatus,createdAt) VALUES(?,'user',?,?,?,?,'completed',?)",
      ).run(userId, JSON.stringify('RAW_ORPHAN_PRESSURE_FIXTURE'), conversationId, generationRunId, principalId, new Date().toISOString());
      const manager = { query: async (sql, params = []) => db.query(sql).all(...params) };
      const seeded = await seedJournalReferencePayload(manager, { conversationId, projectId, principalId, generationRunId, messageId, parts });
      db.query("UPDATE execution_trace_entity SET status='running' WHERE id=?").run(seeded.executionId);
      db.query("UPDATE execution_model_call_entity SET status='streaming' WHERE id=?").run(seeded.callId);
      db.query('UPDATE response_part_batch_entity SET messageId=NULL WHERE executionId=?').run(seeded.executionId);
      if (db.query("SELECT count(*) n FROM message_entity WHERE conversationId=? AND role='assistant'").get(conversationId).n !== 0)
        throw Error('RAW_ORPHAN_ASSISTANT_ALREADY_EXISTS');
      const ledger = createHash('sha256');
      for (const b of seeded.batches)
        ledger.update(JSON.stringify([b.id, seeded.executionId, seeded.callId, b.sequence, b.partIndexStart, b.partIndexEnd, b.canonicalDigest]));
      db.exec('COMMIT');
      return {
        ...expected,
        ledgerSha256: ledger.digest('hex'),
        conversationId,
        projectId,
        agentId,
        principalId,
        generationRunId,
        messageId,
        userId,
        executionId: seeded.executionId,
        callId: seeded.callId,
        batches: seeded.batches.length,
        source: seeded.source,
        assistantBeforeBoot: 0,
        fixtureId: 'raw-orphan-2000x4096-v1',
      };
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  } finally {
    db.close();
  }
}
