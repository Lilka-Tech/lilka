import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DataSource } from 'typeorm';
import { closedStreamPresentation, readClosedExecutionDetails } from '@/server/lilka/messages/domain/services/closed-execution-details';

test('real SQLite closed detail pages preserve Unicode and reject foreign ownership, changed cursor and oversized legacy body', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'closed-details-'));
  const db = await new DataSource({ type: 'sqlite', database: path.join(directory, 'closed.sqlite'), entities: [] }).initialize();
  try {
    await db.query(
      'CREATE TABLE conversation_generation_run_entity(id TEXT,conversationId TEXT,executorKind TEXT,status TEXT,checkpointVersion INTEGER,updatedAt TEXT,closedCheckpoint TEXT)',
    );
    const body = JSON.stringify({ observations: [{ value: '🙂漢字'.repeat(20000) }], trace: [{ outcome: 'ok' }] });
    await db.query("INSERT INTO conversation_generation_run_entity VALUES('run','conversation','closed','completed',1,'v1',?)", [body]);
    let offset: number | null = 0,
      version: string | undefined,
      text = '';
    let pages = 0;
    while (offset !== null) {
      const page = await readClosedExecutionDetails(db, { runId: 'run', conversationId: 'conversation', offset, sourceVersion: version });
      expect(page.runId).toBe('run');
      expect(page.conversationId).toBe('conversation');
      expect(Buffer.byteLength(page.text)).toBeLessThanOrEqual(65536);
      text += page.text;
      offset = page.nextOffset;
      version = page.sourceVersion;
      pages++;
    }
    expect(text).toBe(body);
    expect(pages).toBeGreaterThan(1);
    await expect(readClosedExecutionDetails(db, { runId: 'run', conversationId: 'foreign' })).rejects.toThrow('does not belong');
    await expect(readClosedExecutionDetails(db, { runId: 'run', conversationId: 'conversation', offset: 1 })).rejects.toThrow('CURSOR_INVALID');
    await db.query("UPDATE conversation_generation_run_entity SET updatedAt='v2'");
    await expect(readClosedExecutionDetails(db, { runId: 'run', conversationId: 'conversation', offset: 16384, sourceVersion: version })).rejects.toThrow(
      'SOURCE_CHANGED',
    );
    await db.query('UPDATE conversation_generation_run_entity SET closedCheckpoint=?', ['x'.repeat(1048577)]);
    await expect(readClosedExecutionDetails(db, { runId: 'run', conversationId: 'conversation' })).rejects.toThrow('OVERSIZE_LEGACY');
    const projected = closedStreamPresentation({ value: 'x'.repeat(100000) }, { runId: 'run', conversationId: 'conversation' }) as any;
    expect(projected.presentationOmitted).toBe(true);
    expect(projected.detailReference.endpoint).toBe('messageRouter.queryConversationClosedExecutionDetails');
    expect(JSON.stringify(projected).length).toBeLessThan(1024);
  } finally {
    await db.destroy();
    await rm(directory, { recursive: true, force: true });
  }
});
