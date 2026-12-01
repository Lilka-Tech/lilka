// nestjs-doctor-ignore-file architecture/no-repository-in-controllers
// nestjs-doctor-ignore-file architecture/no-business-logic-in-controllers
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { BadRequestException, Controller, Get, Headers, Optional, Param, Query, ServiceUnavailableException, StreamableFile } from '@nestjs/common';
import { ConversationRepository } from '@/server/lilka/conversations/domain/repositories/conversation.repository';
import { journalTranscriptReferenceFromParts } from '@/server/shared/helpers/journal-transcript-reference';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { collectPresentationSecrets, redactPresentationText, redactPresentationValue } from '@/shared/helpers/presentation-redaction.helper';
import { MessagesRepository } from '../../domain/repositories/messages.repository';
import { exportSpoolManager, type OwnedExportSpool, OwnedExportSpoolManager } from '../../domain/services/owned-export-spool';

/** Bounded private snapshot; no renderer aggregation or second database pass. */
@Controller('conversations')
export class ConversationExportController {
  private active = 0;
  constructor(
    private readonly conversations: ConversationRepository,
    private readonly messages: MessagesRepository,
    @Optional() private readonly spools?: OwnedExportSpoolManager,
  ) {}
  @Get(':id/export')
  async export(@Param('id') rawId: string, @Query('format') format = 'json', @Headers('sec-fetch-site') fetchSite?: string) {
    if (fetchSite === 'cross-site') throw new BadRequestException('EXPORT_ORIGIN_INVALID');
    const id = UuidSchema.parse(rawId);
    if (format !== 'json' && format !== 'markdown') throw new BadRequestException('EXPORT_FORMAT_INVALID');
    if (this.active >= 2) throw new ServiceUnavailableException('EXPORT_CAPACITY');
    // Reserve before metadata I/O too; failed preparation releases the same ownership.
    this.active++;
    let released = false,
      started = false;
    const release = () => {
      if (!released) {
        released = true;
        this.active--;
      }
    };
    let conversation: Awaited<ReturnType<ConversationRepository['findConversationMetadataById']>>;
    try {
      conversation = await this.conversations.findConversationMetadataById(id);
    } catch (error) {
      release();
      throw error;
    }
    const cancellation = new AbortController();
    const signal = cancellation.signal;
    const self = this;
    async function* chunks() {
      started = true;
      let spool: OwnedExportSpool | undefined;
      try {
        signal.throwIfAborted();
        const manager = self.spools ?? exportSpoolManager(path.join(resolveLilkaDataDirectory(), 'private-export-spool'));
        spool = await manager.create(signal);
        const secrets = new Set(collectPresentationSecrets(conversation));
        const iterator = self.messages.iterateDurableHistory(id)[Symbol.asyncIterator]();
        try {
          while (true) {
            signal.throwIfAborted();
            const next = await iterator.next();
            signal.throwIfAborted();
            if (next.done) break;
            const remember = (value: unknown) => {
              for (const secret of collectPresentationSecrets(value)) secrets.add(secret);
              if ([...secrets].reduce((sum, entry) => sum + Buffer.byteLength(entry), 0) > 262144) throw new Error('EXPORT_REDACTION_BUDGET');
            };
            const message = next.value;
            remember(message);
            if (journalTranscriptReferenceFromParts(message.streamParts)) {
              const { streamParts: _reference, ...metadata } = message;
              await spool.write(JSON.stringify({ kind: 'message-start', message: metadata }) + '\n', signal);
              await self.messages.visitDurableMessageJournalParts(
                id,
                message.id,
                async (part) => {
                  signal.throwIfAborted();
                  remember(part);
                  await spool!.write(JSON.stringify({ kind: 'journal-part', part }) + '\n', signal);
                },
                signal,
              );
              await spool.write('{"kind":"message-end"}\n', signal);
            } else await spool.write(JSON.stringify({ kind: 'message', message }) + '\n', signal);
          }
        } finally {
          await iterator.return?.(undefined);
        }
        await spool.finish();
        signal.throwIfAborted();
        const known = [...secrets].sort((a, b) => b.length - a.length);
        if (format === 'json') {
          const metadata = redactPresentationValue(
            {
              id: conversation.id,
              title: conversation.title,
              kind: conversation.kind,
              surface: conversation.surface,
              targetId: conversation.targetId,
              targetName: conversation.targetName,
              createdAt: conversation.createdAt,
              updatedAt: conversation.updatedAt,
            },
            known,
          );
          yield JSON.stringify(metadata).slice(0, -1) + ',"messages":[';
        } else yield `# ${redactPresentationText(conversation.title, known)}\n\n`;
        let first = true,
          inJournal = false,
          firstPart = true;
        const input = createReadStream(spool.path);
        const lines = createInterface({ input, crlfDelay: Infinity });
        const markdownMessage = (message: any) => {
          const content =
            typeof message.content === 'string'
              ? message.content
              : message.content.flatMap((part: { type: string; text?: string }) => (part.type === 'text' && 'text' in part ? [part.text] : [])).join('\n');
          return `## ${message.role}\n\n${redactPresentationText(content, known)}\n\n`;
        };
        try {
          for await (const line of lines) {
            signal.throwIfAborted();
            const record = JSON.parse(line);
            if (record.kind === 'journal-part') {
              if (!inJournal) throw new Error('EXPORT_SPOOL_ORDER_INVALID');
              const part = JSON.stringify(redactPresentationValue(record.part, known));
              yield format === 'json' ? `${firstPart ? '' : ','}${part}` : `    ${firstPart ? '' : ','}${part}\n`;
              firstPart = false;
              continue;
            }
            if (record.kind === 'message-end') {
              if (!inJournal) throw new Error('EXPORT_SPOOL_ORDER_INVALID');
              yield format === 'json' ? ']}' : '    ]\n\n';
              inJournal = false;
              continue;
            }
            if (inJournal || !['message', 'message-start'].includes(record.kind)) throw new Error('EXPORT_SPOOL_ORDER_INVALID');
            const message = record.message;
            const safe = redactPresentationValue({ ...message, authorId: message.actorUserId ?? null }, known);
            if (record.kind === 'message-start') {
              inJournal = true;
              firstPart = true;
              if (format === 'json') {
                yield `${first ? '' : ','}${JSON.stringify(safe).slice(0, -1)},"streamParts":[`;
                first = false;
              } else {
                yield markdownMessage(message);
                yield '    [\n';
              }
            } else if (format === 'json') {
              yield `${first ? '' : ','}${JSON.stringify(safe)}`;
              first = false;
            } else {
              yield markdownMessage(message);
              if (message.streamParts?.length) {
                const text = JSON.stringify(redactPresentationValue(message.streamParts, known));
                const fence = '`'.repeat([...text.matchAll(/`+/g)].reduce((length, match) => Math.max(length, match[0].length + 1), 3));
                yield `${fence}json\n${text}\n${fence}\n\n`;
              }
            }
          }
          if (inJournal) throw new Error('EXPORT_SPOOL_INCOMPLETE');
        } finally {
          lines.close();
          input.destroy();
        }
        if (format === 'json') yield ']}';
      } finally {
        try {
          await spool?.cleanup();
        } finally {
          release();
        }
      }
    }
    const stream = Readable.from(chunks());
    const destroy = stream.destroy.bind(stream);
    // close fires only after async iterator.return settles; signal at destroy invocation instead.
    stream.destroy = (error?: Error) => {
      if (!signal.aborted) cancellation.abort(error ?? new Error('EXPORT_ABANDONED'));
      if (!started) release();
      return destroy(error);
    };
    stream.once('error', (error) => {
      if (!signal.aborted) cancellation.abort(error);
    });
    stream.once('close', () => {
      if (!signal.aborted) cancellation.abort(new Error('EXPORT_CLOSED'));
      if (!started) release();
    });
    return new StreamableFile(stream, {
      type: format === 'json' ? 'application/json' : 'text/markdown; charset=utf-8',
      disposition: `attachment; filename="conversation-${id}.${format === 'json' ? 'json' : 'md'}"`,
    });
  }
}
