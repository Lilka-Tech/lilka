import type { EntityManager } from 'typeorm';
import { DEFAULT_JOURNAL_PART_MAX_BYTES } from '@/server/lilka/messages/journal/application/services/journal-part-buffer';
import { journalTranscriptReferenceFromParts } from '@/server/shared/helpers/journal-transcript-reference';
import type { JournalTranscriptReferencePart, StoredStreamPart } from '@/server/shared/types/message-generation.type';
import type { MessageEntity } from '../entities/message.entity';
import { ContextSourceOwner } from './context-source-owner';
import { type MessageJournalReferenceInput, preflightMessageJournalReference, withMessageJournalReferenceReader } from './message-journal-reference.service';

const sameSource = (a: JournalTranscriptReferencePart | null | undefined, b: JournalTranscriptReferencePart) =>
  Boolean(
    a &&
      a.type === b.type &&
      a.version === b.version &&
      a.executionId === b.executionId &&
      a.throughSequence === b.throughSequence &&
      a.ownerKind === b.ownerKind &&
      (a.ownerKind !== 'task' || (b.ownerKind === 'task' && a.taskInputMessageId === b.taskInputMessageId)),
  );
async function planSource(manager: EntityManager, message: MessageEntity) {
  const reference = journalTranscriptReferenceFromParts(message.streamParts);
  if (!reference) return null;
  const scope: MessageJournalReferenceInput =
    reference.ownerKind === 'task'
      ? { messageId: message.id, taskId: message.taskId ?? undefined, representation: 'canonical-raw', maxPageBytes: DEFAULT_JOURNAL_PART_MAX_BYTES }
      : {
          messageId: message.id,
          conversationId: message.conversationId ?? undefined,
          representation: 'canonical-raw',
          maxPageBytes: DEFAULT_JOURNAL_PART_MAX_BYTES,
        };
  if (!scope.taskId && !scope.conversationId) throw new Error('JOURNAL_TRANSCRIPT_OWNER_MISSING');
  const inventory = await preflightMessageJournalReference(manager, scope);
  if (!sameSource(inventory.source, reference)) throw new Error('JOURNAL_TRANSCRIPT_SOURCE_CHANGED');
  if (![inventory.bytes, inventory.parts, inventory.batches].every((value) => Number.isSafeInteger(value) && value >= 0))
    throw new Error('JOURNAL_TRANSCRIPT_INVENTORY_INVALID');
  return { reference, scope, inventory };
}
async function visitPlan(
  manager: EntityManager,
  message: MessageEntity,
  plan: NonNullable<Awaited<ReturnType<typeof planSource>>>,
  consume: (part: StoredStreamPart) => Promise<void> | void,
  signal?: AbortSignal,
) {
  await withMessageJournalReferenceReader(manager, plan.scope, async (reader) => {
    if (
      !sameSource(reader.inventory.source, plan.reference) ||
      (['bytes', 'parts', 'batches'] as const).some((key) => reader.inventory[key] !== plan.inventory[key])
    )
      throw new Error('JOURNAL_TRANSCRIPT_INVENTORY_CHANGED');
    let afterSequence: number | undefined,
      afterPartIndex: number | undefined,
      count = 0;
    while (true) {
      signal?.throwIfAborted();
      const next = await reader.withPage({ afterSequence, afterPartIndex }, async (page) => {
        if (page.representation !== 'canonical-raw' || page.messageId !== message.id || !sameSource(page.source, plan.reference))
          throw new Error('JOURNAL_TRANSCRIPT_SOURCE_CHANGED');
        for (const part of page.parts) {
          signal?.throwIfAborted();
          if (++count > plan.inventory.parts) throw new Error('JOURNAL_TRANSCRIPT_PART_INVENTORY_CHANGED');
          if (part.payload.type === 'journal-transcript-reference') throw new Error('JOURNAL_TRANSCRIPT_NESTED_REFERENCE');
          await consume(part.payload as StoredStreamPart);
        }
        if (page.done !== (page.nextCursor === null)) throw new Error('JOURNAL_TRANSCRIPT_CURSOR_INVALID');
        return page.nextCursor;
      });
      if (!next) break;
      if (
        afterSequence !== undefined &&
        (next.afterSequence < afterSequence || (next.afterSequence === afterSequence && next.afterPartIndex <= (afterPartIndex ?? -1)))
      )
        throw new Error('JOURNAL_TRANSCRIPT_CURSOR_NOT_ADVANCING');
      afterSequence = next.afterSequence;
      afterPartIndex = next.afterPartIndex;
    }
    if (count !== plan.inventory.parts) throw new Error('JOURNAL_TRANSCRIPT_PART_INVENTORY_CHANGED');
  });
}

/** A spool consumes each page while its real callback still owns the byte lease.
 * No full transcript, result list or decoded batch list survives between pages. */
export async function visitJournalMessageParts(
  manager: EntityManager,
  message: MessageEntity,
  consume: (part: StoredStreamPart) => Promise<void> | void,
  signal?: AbortSignal,
): Promise<void> {
  const plan = await planSource(manager, message);
  if (!plan) throw new Error('JOURNAL_TRANSCRIPT_REFERENCE_REQUIRED');
  await visitPlan(manager, message, plan, consume, signal);
}

/** Context requires a complete source: inventory precedes decoding, and the
 * caller owns every expanded part until the actual provider/compressor settles. */
export async function materializeJournalMessage(
  manager: EntityManager,
  message: MessageEntity,
  owner: ContextSourceOwner,
  signal?: AbortSignal,
): Promise<MessageEntity> {
  const plan = await planSource(manager, message);
  if (!plan) return message;
  const parts = await owner.hydrate(
    async () => ({ bytes: plan.inventory.bytes, rows: plan.inventory.parts }),
    async () => {
      const result: StoredStreamPart[] = [];
      await visitPlan(
        manager,
        message,
        plan,
        (part) => {
          result.push(part);
        },
        signal,
      );
      return result;
    },
    signal,
  );
  return { ...message, streamParts: parts };
}
export async function materializeJournalHistory(
  manager: EntityManager,
  messages: MessageEntity[],
  owner: ContextSourceOwner,
  signal?: AbortSignal,
): Promise<MessageEntity[]> {
  const result: MessageEntity[] = [];
  for (const message of messages) result.push(await materializeJournalMessage(manager, message, owner, signal));
  return result;
}
