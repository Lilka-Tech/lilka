import { afterEach, expect, test } from 'bun:test';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ConversationGenerationRunEntity } from '@/server/lilka/messages/domain/entities/conversation-generation-run.entity';
import { ConversationGenerationRunRepositoryAdapter } from '@/server/lilka/messages/outbound/adapters/conversation-generation-run.repository.adapter';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { agentId, cleanup, conversationId, fixture, settle } from '../../../../fixtures/cognitive-runtime/closed-conversation-production.fixture';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';

afterEach(() => {
  for (const close of cleanup.splice(0)) close();
});

test('public persisted run survives a service restart and concurrent resume claims execute each effect once', async () => {
  const db = await createLilkaSqliteDataSource().initialize();
  try {
    await db.getRepository(ConversationEntity).save({ id: conversationId, title: 'Closed resume', kind: ConversationKind.AGENT });
    const repository = new ConversationGenerationRunRepositoryAdapter(db.getRepository(ConversationGenerationRunEntity), { debug() {}, info() {} } as any);
    const f = fixture({ helper: true, missing: true, runRepository: repository });
    const started = await f.router.startConversationGeneration({ conversationId, agentId, userPrompt: 'read my project status' } as any);
    const waiting = await settle(f.service, started.runId);
    expect(waiting.status).toBe('waiting_input');
    expect(f.effects).toEqual([{}]);
    const before = await repository.findById(started.runId);
    expect(before?.closedCheckpoint?.completedEffectFingerprints).toHaveLength(1);
    const firstFingerprint = (before!.closedCheckpoint!.completedEffectFingerprints as string[])[0]!;
    expect(firstFingerprint).toMatch(/^[a-f0-9]{32}$/);
    const first = f.restart();
    const second = f.restart();
    await expect(first.resumeClosedExecution({ runId: started.runId, expectedVersion: waiting.checkpointVersion!, values: { folder: 42 } })).rejects.toThrow(
      'schema',
    );
    expect((await repository.findById(started.runId))?.checkpointVersion).toBe(waiting.checkpointVersion);
    const resumed = await Promise.allSettled([
      first.resumeClosedExecution({ runId: started.runId, expectedVersion: waiting.checkpointVersion!, values: { folder: 'src' } }),
      second.resumeClosedExecution({ runId: started.runId, expectedVersion: waiting.checkpointVersion!, values: { folder: 'src' } }),
    ]);
    expect(resumed.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    const winner = resumed[0]?.status === 'fulfilled' ? first : second;
    const finished = await settle(winner, started.runId);
    expect(finished.status).toBe('completed');
    expect(f.effects).toEqual([{}, { query: 'read my project status', folder: 'src', accountName: 'caleul' }]);
    const after = await repository.findById(started.runId);
    expect(after?.closedCheckpoint?.completedEffectFingerprints).toHaveLength(2);
    expect(after?.closedCheckpoint?.completedEffectFingerprints).toContain(firstFingerprint);
    expect(after?.effectCount).toBe(2);
    expect(after?.checkpointVersion).toBe(waiting.checkpointVersion! + 1);
    expect(finished.activity?.filter((item) => item.kind === 'effect')).toHaveLength(2);
    await expect(
      second.resumeClosedExecution({ runId: started.runId, expectedVersion: waiting.checkpointVersion!, values: { folder: 'src' } }),
    ).rejects.toThrow();
    expect(f.effects).toHaveLength(2);
    expect(f.generativeCalls()).toBe(0);
  } finally {
    await db.destroy();
  }
});
