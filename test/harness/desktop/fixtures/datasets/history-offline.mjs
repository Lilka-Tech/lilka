import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
export const historyMarker = (index) => `HISTORY_INDEX_${String(index).padStart(5, '0')}`;
export async function prepareStoppedHistoryFixture({ databasePath, dataRoot, signal, seeded, count }) {
  if (
    ![100, 1000, 10000].includes(count) ||
    !path.isAbsolute(databasePath) ||
    !path.isAbsolute(dataRoot) ||
    !path.resolve(databasePath).startsWith(path.resolve(dataRoot) + path.sep)
  )
    throw Error('HISTORY_PRIVATE_OFFLINE_REQUIRED');
  signal?.throwIfAborted();
  const { Database } = await import('bun:sqlite'),
    db = new Database(databasePath);
  const checkpointId = randomUUID(),
    ids = [];
  try {
    const conversation = db.query('SELECT id,projectId,targetId FROM conversation_entity WHERE id=?').get(seeded.http.conversationId);
    if (
      conversation?.projectId !== seeded.projectId ||
      conversation.targetId !== seeded.http.agentId ||
      db.query('SELECT count(*) n FROM message_entity WHERE conversationId=?').get(conversation.id).n !== 0
    )
      throw Error('HISTORY_EMPTY_API_SEEDED_OWNER_REQUIRED');
    const excludedCount = Math.max(0, count - 100),
      summary = `HISTORY_CHECKPOINT_${count}_CANONICAL`,
      source = [];
    const insert = db.query(
      'INSERT INTO message_entity(id,conversationId,role,content,input,output,createdAt,acceptedAt,persistedAt,contextExcluded,contextExclusionReason,lifecycleStatus) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
    );
    db.transaction(() => {
      for (let index = 0; index < count; index++) {
        signal?.throwIfAborted();
        const id = randomUUID(),
          role = index % 2 ? 'assistant' : 'user',
          text = historyMarker(index),
          timestamp = new Date(Date.UTC(2026, 0, 1) + index * 1000).toISOString().replace('T', ' ').replace('Z', '');
        ids.push(id);
        if (index < excludedCount) source.push(`message:${id}`);
        insert.run(
          id,
          conversation.id,
          role,
          JSON.stringify(role === 'user' ? [{ type: 'text', text }] : text),
          role === 'user' ? text : null,
          role === 'assistant' ? text : null,
          timestamp,
          timestamp,
          timestamp,
          index < excludedCount ? 1 : 0,
          index < excludedCount ? 'compaction' : null,
          'completed',
        );
      }
      db.query(
        "INSERT INTO context_checkpoint_entity(id,ownerType,ownerId,version,idempotencyKey,reason,status,sourceReferences,retainedSourceReferences,summary,modelMetadata) VALUES(?,'conversation',?,1,?,'conversation-context-window','completed',?,?,?,?)",
      ).run(checkpointId, conversation.id, `history-${count}`, JSON.stringify(source), '[]', summary, JSON.stringify({ backend: 'model' }));
      db.query("INSERT INTO context_checkpoint_pointer_entity(ownerKey,ownerType,ownerId,activeCheckpointId,activeVersion) VALUES(?,'conversation',?,?,1)").run(
        `conversation:${conversation.id}`,
        conversation.id,
        checkpointId,
      );
    })();
    const actual = db
      .query('SELECT id FROM message_entity WHERE conversationId=? ORDER BY createdAt,id')
      .all(conversation.id)
      .map((row) => row.id);
    const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    if (hash(actual) !== hash(ids)) throw Error('HISTORY_OFFLINE_ORDER_MISMATCH');
    return {
      source: 'owned-offline-H04',
      count,
      conversationId: conversation.id,
      projectId: seeded.projectId,
      checkpointId,
      checkpointSummary: summary,
      excludedCount,
      idsSha256: hash(ids),
      searchMarker: historyMarker(1),
      requiredPromptMarkers: [summary, historyMarker(count - 1)],
      forbiddenPromptMarkers: excludedCount ? [historyMarker(0), historyMarker(excludedCount - 1)] : [],
      prompt: `HISTORY_SEND_${count}`,
      final: `HISTORY_FINAL_${count}`,
    };
  } finally {
    db.close();
  }
}
