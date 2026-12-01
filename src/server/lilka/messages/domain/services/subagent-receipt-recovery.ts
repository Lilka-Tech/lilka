import type { DataSource } from 'typeorm';
import { replayStreamBudget, reserveStreamBytes, StreamCapacityError } from '@/server/shared/helpers/http/stream-resource-budget';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { ConversationOrphanPrefixRecoveryService } from './conversation-orphan-prefix-recovery.service';

type Report = { recovered: number; skipped: number };
type Gate = { connection: unknown; ready: Promise<Report>; deferred: Set<string>; release?: () => void; resumed?: Promise<Report> };
const gates = new WeakMap<DataSource, Gate>();
const meta = (alias: string) => `(CASE WHEN json_valid(${alias}.providerMetadata) THEN ${alias}.providerMetadata ELSE '{}' END)`;
const parts = (alias: string) => `(CASE WHEN json_valid(${alias}.streamParts) THEN ${alias}.streamParts ELSE '[]' END)`;
const r = (path: string) => `json_extract(${meta('t')},'$.subagentDelivery.${path}')`;
const processing = `t.role='user' AND ${r('executionStatus')}='processing'`;

/** Single backend/data-root startup recovery. This is not a fence against another process using the same database. */
export function recoverOrphanSubagentReceipts(
  db: DataSource,
  isLiveGeneration: (runId: string) => boolean = () => false,
  schemaDeferredOnly = false,
): Promise<{ recovered: number; skipped: number }> {
  if (!db.isInitialized || !('databaseConnection' in db.driver) || !db.driver.databaseConnection)
    return Promise.reject(new Error('SUBAGENT_RECEIPT_CONNECTION_REQUIRED'));
  const connection = db.driver.databaseConnection;
  const previous = gates.get(db);
  if (previous && previous.connection !== connection) {
    previous.release?.();
    previous.release = undefined;
    previous.deferred.clear();
  }
  if (previous?.connection === connection && !schemaDeferredOnly) return previous.ready;
  if (schemaDeferredOnly && (!previous || previous.connection !== connection || !previous.deferred.size)) return Promise.resolve({ recovered: 0, skipped: 0 });
  if (schemaDeferredOnly && previous?.resumed) return previous.resumed;
  const gate: Gate = schemaDeferredOnly ? previous! : { connection, ready: Promise.resolve({ recovered: 0, skipped: 0 }), deferred: new Set() };
  const allowed = schemaDeferredOnly ? gate.deferred : undefined;
  const allowedIds = allowed ? JSON.stringify([...allowed]) : undefined;
  const ready = Promise.resolve().then(() =>
    runSerializedTransaction(db, async (manager) => {
      const [tables] = await manager.query(
        "SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name IN ('message_entity','conversation_entity','project_entity')",
      );
      if (tables.count !== 3) return { recovered: 0, skipped: 0 };
      const [runTable] = await manager.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='conversation_generation_run_entity'");
      const runColumns: Array<{ name: string }> = runTable ? await manager.query('PRAGMA table_info(conversation_generation_run_entity)') : [];
      const hasErrorCode = runColumns.some((column) => column.name === 'errorCode');
      const [journalTables] = await manager.query(
        "SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name IN ('execution_trace_entity','execution_model_call_entity','response_part_batch_entity','trace_event_entity')",
      );
      const prefixReady =
        journalTables.count === 4 &&
        ['errorCode', 'canResend', 'error', 'startedAt', 'completedAt'].every((name) => runColumns.some((column) => column.name === name));
      const prefix = new ConversationOrphanPrefixRecoveryService(db);
      let cursor = 0,
        recovered = 0;
      for (;;) {
        const rows: Array<{ cursor: number; targetId: string; sourceId: string; conversationId: string; runId: string }> = await manager.query(
          `
        SELECT t.rowid AS cursor,t.id AS targetId,s.id AS sourceId,t.conversationId,${r('generationRunId')} AS runId
        FROM message_entity t JOIN message_entity s ON s.id=${r('sourceMessageId')}
        JOIN conversation_entity c ON c.id=t.conversationId JOIN conversation_entity p ON p.id=s.conversationId
        LEFT JOIN project_entity project ON project.id=c.projectId
        WHERE t.rowid>? AND ${processing} ${allowedIds ? 'AND t.id IN (SELECT value FROM json_each(?))' : ''}
          AND s.role='assistant' AND s.contextExclusionReason='subagent_delivery_receipt' AND t.actorUserId IS NOT NULL AND t.actorUserId=s.actorUserId
          AND c.parentConversationId=p.id AND c.projectId IS p.projectId AND (c.projectId IS NULL OR project.ownerId=t.actorUserId)
          AND ${r('messageId')}=t.id AND ${r('subagentId')}=c.id AND ${r('conversationId')}=c.id
          AND ${r('receiptId')}=t.generationRunId AND typeof(${r('generationRunId')})='text'
          AND ${r('conversationMessage.sourceConversationId')}=p.id AND ${r('conversationMessage.targetConversationId')}=c.id
          AND json_extract(${meta('t')},'$.conversationMessage')=${r('conversationMessage')}
          AND json_extract(${meta('s')},'$.subagentDeliveryReceipt')=json_extract(${meta('t')},'$.subagentDelivery')
          AND json_array_length(${parts('s')})=2
          AND json_extract(${parts('s')},'$[0].type')='tool-call' AND json_extract(${parts('s')},'$[1].type')='tool-result'
          AND json_extract(${parts('s')},'$[0].input.subagentId')=c.id AND json_extract(${parts('s')},'$[0].input.message')=${r('conversationMessage.message')}
          AND json_extract(${parts('s')},'$[1].output.durableReceipt')=1
          AND json_remove(CASE WHEN json_type(${parts('s')},'$[1].output')='object' THEN json_extract(${parts('s')},'$[1].output') ELSE '{}' END,'$.durableReceipt')=json_extract(${meta('s')},'$.subagentDeliveryReceipt')
          AND json_extract(${parts('s')},'$[0].toolName')='message_subagent' AND json_extract(${parts('s')},'$[1].toolName')='message_subagent'
          AND json_extract(${parts('s')},'$[0].toolCallId')='delivery:'||${r('receiptId')}
          AND json_extract(${parts('s')},'$[1].toolCallId')='delivery:'||${r('receiptId')}
          AND json_extract(${parts('s')},'$[1].output.receiptId')=${r('receiptId')}
        ORDER BY t.rowid LIMIT 64`,
          allowedIds ? [cursor, allowedIds] : [cursor],
        );
        if (!rows.length) break;
        for (const row of rows) {
          cursor = row.cursor;
          if ((allowed && !allowed.has(row.targetId)) || isLiveGeneration(row.runId)) continue;
          let interrupted = false;
          if (runTable) {
            const [run] = await manager.query(
              `SELECT conversationId,status,${hasErrorCode ? 'errorCode' : 'NULL AS errorCode'} FROM conversation_generation_run_entity WHERE id=?`,
              [row.runId],
            );
            if (run && run.conversationId !== row.conversationId) continue;
            interrupted = Boolean(run && (['pending', 'running'].includes(run.status) || run.errorCode === 'runtime_restart'));
            if (interrupted) {
              if (!prefixReady) {
                if (schemaDeferredOnly) throw new Error('SUBAGENT_RECEIPT_SCHEMA_NOT_READY');
                if (!gate.deferred.has(row.targetId)) {
                  if (gate.deferred.size >= 1024) throw new StreamCapacityError('Receipt schema-deferred scope limit exceeded');
                  gate.release ??= reserveStreamBytes(replayStreamBudget, 1024 * 512);
                  gate.deferred.add(row.targetId);
                }
                continue;
              }
              await prefix.recover(row.runId);
            }
          }
          if (prefixReady) {
            const [inlineTrace] = await manager.query(
              `SELECT t.id,c.projectId,u.actorUserId FROM execution_trace_entity t
              JOIN conversation_entity c ON c.id=t.conversationId JOIN message_entity u ON u.id=?
              WHERE t.conversationId=? AND t.generationRunId=? AND t.kind='conversation' AND t.projectId IS c.projectId LIMIT 1`,
              [row.targetId, row.conversationId, row.runId],
            );
            if (inlineTrace) {
              const [run] = runTable ? await manager.query('SELECT id FROM conversation_generation_run_entity WHERE id=?', [row.runId]) : [];
              if (!run) {
                interrupted = true;
                await prefix.recoverInline({
                  runId: row.runId,
                  conversationId: row.conversationId,
                  principalId: inlineTrace.actorUserId,
                  projectId: inlineTrace.projectId,
                });
              }
            }
          }
          const assistants: Array<{ id: string; lifecycleStatus: string }> = await manager.query(
            "SELECT id,lifecycleStatus FROM message_entity WHERE conversationId=? AND generationRunId=? AND role='assistant' AND contextExclusionReason IS NOT 'subagent_delivery_receipt' ORDER BY rowid LIMIT 2",
            [row.conversationId, row.runId],
          );
          if (assistants.length > 1) continue;
          const assistant = assistants[0];
          if (assistant && !['completed', 'failed', 'cancelled'].includes(assistant.lifecycleStatus)) continue;
          const status = assistant
            ? assistant.lifecycleStatus === 'completed'
              ? 'completed'
              : assistant.lifecycleStatus === 'cancelled'
                ? 'cancelled'
                : 'failed'
            : 'failed';
          const text = assistant
            ? `(SELECT CASE WHEN json_valid(a.content) THEN CASE json_type(a.content) WHEN 'text' THEN json_extract(a.content,'$') WHEN 'array' THEN COALESCE((SELECT group_concat(json_extract(j.value,'$.text'),'') FROM json_each(a.content) j WHERE json_extract(j.value,'$.type')='text'),'') ELSE '' END ELSE '' END FROM message_entity a WHERE a.id=?)`
            : "''";
          const parameters: unknown[] = [status];
          if (assistant) parameters.push(assistant.id);
          parameters.push(row.sourceId);
          await manager.query(
            `UPDATE message_entity SET providerMetadata=json_set(providerMetadata,'$.subagentDeliveryReceipt.executionStatus',?,'$.subagentDeliveryReceipt.text',${text}) WHERE id=?`,
            parameters,
          );
          if (status === 'failed')
            await manager.query("UPDATE message_entity SET providerMetadata=json_set(providerMetadata,'$.subagentDeliveryReceipt.error',?) WHERE id=?", [
              assistant && !interrupted ? 'Child generation failed' : 'runtime_restart',
              row.sourceId,
            ]);
          else
            await manager.query("UPDATE message_entity SET providerMetadata=json_remove(providerMetadata,'$.subagentDeliveryReceipt.error') WHERE id=?", [
              row.sourceId,
            ]);
          await manager.query(
            "UPDATE message_entity SET streamParts=json_set(streamParts,'$[1].output',json_set(json_extract(providerMetadata,'$.subagentDeliveryReceipt'),'$.durableReceipt',json('true'))) WHERE id=?",
            [row.sourceId],
          );
          await manager.query(
            "UPDATE message_entity SET providerMetadata=json_set(providerMetadata,'$.subagentDelivery',json_extract((SELECT providerMetadata FROM message_entity WHERE id=?),'$.subagentDeliveryReceipt')) WHERE id=?",
            [row.sourceId, row.targetId],
          );
          recovered++;
        }
      }
      const [remaining] = await manager.query(`SELECT COUNT(*) AS count FROM message_entity t WHERE ${processing}`);
      return { recovered, skipped: remaining.count };
    }),
  );
  const guarded = ready.catch((error) => {
    gate.release?.();
    gate.release = undefined;
    gate.deferred.clear();
    throw error;
  });
  if (schemaDeferredOnly) {
    gate.resumed = guarded.finally(() => {
      gate.release?.();
      gate.release = undefined;
      gate.deferred.clear();
    });
    return gate.resumed;
  }
  gate.ready = guarded;
  gates.set(db, gate);
  return guarded;
}

export function releaseDeferredReceiptRecovery(db: DataSource): void {
  const gate = gates.get(db);
  gate?.release?.();
  if (gate) {
    gate.release = undefined;
    gate.deferred.clear();
  }
}
