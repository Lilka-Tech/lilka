import { createHash } from 'node:crypto';
import path from 'node:path';
export const sha = (text) => createHash('sha256').update(text).digest('hex');
export async function until(fn, signal, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    signal?.throwIfAborted();
    try {
      return await fn();
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw last ?? Error('LOCAL_CAMPAIGN_DEADLINE');
}
export async function submitThroughUi(page, projectId, conversationId, prompt) {
  await page.evaluate((route) => {
    location.hash = route;
  }, `#/projects/${projectId}/work?conversation=${conversationId}`);
  const composer = page.getByRole('textbox', { name: /^(Message|Mensagem)$/i });
  await composer.waitFor({ state: 'visible', timeout: 20000 });
  await composer.fill(prompt);
  await page.getByRole('button', { name: /^(Send|Enviar)$/i }).click();
}
export async function readConversation(databasePath, conversationId) {
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  try {
    return {
      runs: db.query('SELECT id,status,errorCode FROM conversation_generation_run_entity WHERE conversationId=? ORDER BY rowid LIMIT 4').all(conversationId),
      messages: db
        .query('SELECT id,role,content,providerMetadata,lifecycleStatus,generationRunId FROM message_entity WHERE conversationId=? ORDER BY rowid LIMIT 8')
        .all(conversationId),
      batches: db
        .query(
          'SELECT b.id,b.digest,b.body,b.modelCallId,b.partIndexStart,b.partIndexEnd FROM response_part_batch_entity b JOIN execution_trace_entity t ON t.id=b.executionId WHERE t.conversationId=? ORDER BY b.rowid LIMIT 256',
        )
        .all(conversationId),
    };
  } finally {
    db.close();
  }
}
export function committedText(snapshot) {
  const next = new Map();
  let text = '';
  for (const row of snapshot.batches) {
    if (sha(row.body) !== row.digest || row.partIndexStart !== (next.get(row.modelCallId) ?? 0)) throw Error('CORRUPT_JOURNAL');
    const parts = JSON.parse(row.body);
    if (row.partIndexEnd !== row.partIndexStart + parts.length - 1) throw Error('CORRUPT_RANGE');
    parts.forEach((part, index) => {
      if (part.partIndex !== row.partIndexStart + index) throw Error('CORRUPT_PART_INDEX');
      if (['text', 'text-delta'].includes(part.type)) text += part.payload.text ?? part.payload.textDelta ?? part.payload.delta ?? '';
    });
    next.set(row.modelCallId, row.partIndexEnd + 1);
  }
  return text;
}
export function assertImmutablePrefix(before, after) {
  for (const row of before.batches)
    if (
      !after.batches.some(
        (value) =>
          value.id === row.id &&
          value.digest === row.digest &&
          value.modelCallId === row.modelCallId &&
          value.partIndexStart === row.partIndexStart &&
          value.partIndexEnd === row.partIndexEnd,
      )
    )
      throw Error('CONFIRMED_PREFIX_REWRITTEN');
}

export function ownedFixtureDirectory(environment, name) {
  if (typeof environment?.root !== 'string' || !path.isAbsolute(environment.root) || typeof name !== 'string' || !/^[a-z0-9-]{1,64}$/.test(name))
    throw Error('LOCAL_FIXTURE_PRIVATE_ROOT_REQUIRED');
  return path.join(environment.root, 'fixtures', name);
}
