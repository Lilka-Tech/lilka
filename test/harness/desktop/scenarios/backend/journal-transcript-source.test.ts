import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { ContextSourceOwner } from '@/server/lilka/messages/domain/services/context-source-owner';
import { JournalTranscriptRetention } from '@/server/lilka/messages/domain/services/journal-transcript-retention';
import { JournalTranscriptSourceService } from '@/server/lilka/messages/domain/services/journal-transcript-source.service';
import { ExecutionJournalService } from '@/server/lilka/messages/journal/application/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { ResponsePartBatchEntity } from '@/server/lilka/messages/journal/domain/entities/response-part-batch.entity';
import { TraceRedactionService } from '@/server/lilka/messages/journal/domain/services/trace-redaction.service';
import { StreamRunRetention, streamResourceSnapshot } from '@/server/shared/helpers/http/stream-resource-budget';
import type { StoredStreamPart } from '@/server/shared/types/message-generation.type';
import { createJournalReferenceFixture } from '../../fixtures/datasets/journal-reference';

async function fixture(parts?: Array<Record<string, unknown>>, redactedParts?: Array<Record<string, unknown>>) {
  const f = await createJournalReferenceFixture({
    parts,
    redactedParts,
    journalEntities: true,
  });
  await f.db.query("INSERT INTO message_entity(id,conversationId,generationRunId,actorUserId,role)VALUES(?,?,?,?,'user')", [
    randomUUID(),
    f.conversationId,
    f.generationRunId,
    f.principalId,
  ]);
  const journal = new ExecutionJournalService(
    f.db.getRepository(ExecutionModelCallEntity),
    f.db.getRepository(ResponsePartBatchEntity),
    {} as ExecutionTraceService,
    {} as TraceRedactionService,
    f.db,
  );
  return {
    ...f,
    source: new JournalTranscriptSourceService(f.db, journal),
    scope: {
      ownerKind: 'conversation' as const,
      principalId: f.principalId,
      conversationId: f.conversationId!,
      generationRunId: f.generationRunId!,
    },
  };
}
test('large canonical capture keeps bounded reference and exact raw narrative while context preflights full source', async () => {
  const parts = Array.from({ length: 2000 }, (_, i) => ({
    type: 'tool-result',
    toolCallId: `call-${i}`,
    output: `RESULT_${i}_`.padEnd(4096, 'x'),
  }));
  parts.push({
    type: 'text-delta',
    toolCallId: 'final',
    output: '',
    text: 'FINAL_RAW_π🙂漢字',
  } as (typeof parts)[number]);
  const f = await fixture(parts);
  const retained = new StreamRunRetention();
  const context = new ContextSourceOwner();
  try {
    const captured = await f.source.capture(f.executionId, f.scope, (value) => retained.retain(value));
    expect(captured.streamParts).toEqual([captured.reference]);
    expect(captured.anchor?.modelCallId).toBe(f.callId);
    expect(captured.text).toBe('FINAL_RAW_π🙂漢字');
    expect(captured.partCount).toBe(2001);
    expect(retained.snapshot().retainedBytes).toBeLessThan(16384);
    await expect(f.source.materializeForContext(f.executionId, f.scope, context)).rejects.toThrow('CONTEXT_SOURCE_CAPACITY');
  } finally {
    context.close();
    retained.clear();
    await f.close();
  }
  expect(streamResourceSnapshot().replay.usedBytes).toBe(0);
});
test('canonical source uses raw private batches rather than redacted diagnostic content', async () => {
  const f = await fixture([{ type: 'text-delta', text: 'RAW_TOKEN_original' }], [{ type: 'text-delta', text: '[REDACTED]' }]);
  const held = new StreamRunRetention();
  try {
    const captured = await f.source.capture(f.executionId, f.scope, (value) => held.retain(value));
    expect(captured.text).toBe('RAW_TOKEN_original');
    expect(captured.streamParts[0]?.text).toBe('RAW_TOKEN_original');
    await expect(f.source.capture(f.executionId, { ...f.scope, principalId: randomUUID() }, () => {})).rejects.toThrow('JOURNAL_TRANSCRIPT_OWNER_INVALID');
    await f.db.query('UPDATE response_part_batch_entity SET canonicalBody=NULL');
    await expect(f.source.capture(f.executionId, f.scope, () => {})).rejects.toThrow('JOURNAL_TRANSCRIPT_CANONICAL_UNAVAILABLE');
  } finally {
    held.clear();
    await f.close();
  }
});
test('shared reference retention externalizes every registered array, preserves controls and clears ownership', () => {
  const before = streamResourceSnapshot().aggregate.usedBytes;
  const owner = new JournalTranscriptRetention();
  const first: StoredStreamPart[] = [],
    second: StoredStreamPart[] = [];
  for (let i = 0; i < 2000; i++) {
    const chunk: StoredStreamPart = {
      type: 'tool-result',
      toolCallId: `native-${i}`,
      toolName: 'native',
      output: 'x'.repeat(4096),
    };
    owner.append(first, chunk);
    owner.append(second, chunk);
  }
  const control: StoredStreamPart = {
    type: 'tool-call',
    toolCallId: 'route',
    toolName: 'send_task',
    input: { targetStepId: 'next' },
  };
  owner.append(first, control);
  expect(owner.externalized).toBe(true);
  expect(first).toEqual([control]);
  expect(second).toEqual([]);
  expect(owner.snapshot().retainedBytes).toBeLessThan(16384);
  owner.clear();
  expect(first).toEqual([]);
  expect(streamResourceSnapshot().aggregate.usedBytes).toBe(before);
});
test('externalized working set retains tool failures and protocol aliases rather than turning a failed tool into success', () => {
  const before = streamResourceSnapshot().aggregate.usedBytes,
    owner = new JournalTranscriptRetention(256),
    parts: StoredStreamPart[] = [];
  const failure: StoredStreamPart = {
    type: 'tool-result',
    toolCallId: 'failed',
    toolName: 'ordinary',
    output: { success: false, error: 'keep exact failure' },
  };
  const alias: StoredStreamPart = {
    type: 'tool-call',
    toolCallId: 'alias',
    toolName: 'execute_tool',
    input: { name: 'submit_result', args: { result: 'DONE' } },
  };
  owner.append(parts, {
    type: 'tool-result',
    toolCallId: 'large',
    toolName: 'native',
    output: 'x'.repeat(4096),
  });
  owner.append(parts, failure);
  owner.append(parts, alias);
  expect(parts).toEqual([failure, alias]);
  owner.clear();
  expect(streamResourceSnapshot().aggregate.usedBytes).toBe(before);
});
