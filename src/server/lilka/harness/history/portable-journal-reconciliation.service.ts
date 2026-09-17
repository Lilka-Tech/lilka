import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Injectable } from '@nestjs/common';
import type { PortableTombstone } from '@/server/lilka/harness/portable/portable-manifest.schema';
import { PortableJournalService } from './portable-journal.service';

export type PortableHistoryTombstone = Pick<PortableTombstone, 'generation' | 'lastDigest' | 'deletedAt'>;

export type PortableJournalReconciliation =
  | { action: 'identical' }
  | {
      action: 'accept-append';
      source: 'local' | 'incoming';
      appendedBytes: number;
    }
  | { action: 'keep-deleted'; generation: number }
  | {
      action: 'conflict';
      reason: 'prior-line-mutation' | 'independent-ordering' | 'git-markers' | 'stale-generation';
    };

@Injectable()
export class PortableJournalReconciliationService {
  constructor(private readonly journals: PortableJournalService) {}

  async reconcile(input: {
    localPath: string;
    incomingPath: string;
    aggregateGeneration: number;
    tombstone?: PortableHistoryTombstone | null;
  }): Promise<PortableJournalReconciliation> {
    if (input.tombstone && input.aggregateGeneration <= input.tombstone.generation) return { action: 'keep-deleted', generation: input.tombstone.generation };
    if (input.tombstone && input.aggregateGeneration !== input.tombstone.generation + 1) return { action: 'conflict', reason: 'stale-generation' };
    if ((await this.hasConflictMarkers(input.localPath)) || (await this.hasConflictMarkers(input.incomingPath)))
      return { action: 'conflict', reason: 'git-markers' };
    const [localSize, incomingSize] = await Promise.all([
      stat(input.localPath).then((value) => value.size),
      stat(input.incomingPath).then((value) => value.size),
    ]);
    const incomingAgainstLocal = await this.journals.inspectAppendOnly(input.localPath, input.incomingPath);
    if (incomingAgainstLocal === 'identical') return { action: 'identical' };
    if (incomingAgainstLocal === 'append')
      return {
        action: 'accept-append',
        source: 'incoming',
        appendedBytes: incomingSize - localSize,
      };
    const localAgainstIncoming = await this.journals.inspectAppendOnly(input.incomingPath, input.localPath);
    if (localAgainstIncoming === 'append')
      return {
        action: 'accept-append',
        source: 'local',
        appendedBytes: localSize - incomingSize,
      };
    return {
      action: 'conflict',
      reason: localSize === incomingSize ? 'independent-ordering' : 'prior-line-mutation',
    };
  }

  nextRestoredGeneration(tombstone: PortableHistoryTombstone): number {
    if (!Number.isInteger(tombstone.generation) || tombstone.generation < 1) throw new Error('Invalid tombstone generation');
    return tombstone.generation + 1;
  }

  private async hasConflictMarkers(path: string): Promise<boolean> {
    return new Promise<boolean>((resolve, reject) => {
      let remainder = '';
      const stream = createReadStream(path, {
        encoding: 'utf8',
        highWaterMark: 64 * 1024,
      });
      stream.on('data', (chunk: string | Buffer) => {
        const source = `${remainder}${chunk.toString()}`;
        if (/^(?:<{7}|={7}|>{7})(?:\s|$)/m.test(source)) {
          stream.destroy();
          resolve(true);
          return;
        }
        remainder = source.slice(-16);
      });
      stream.on('end', () => resolve(false));
      stream.on('close', () => resolve(false));
      stream.on('error', reject);
    });
  }
}
