import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { type HarnessEventV1, HarnessEventV1Schema } from '@/server/shared/schemas/harness-git.schema';
import { HarnessFilesystemStore } from './harness-filesystem.store';
import { HarnessSecurityService } from './harness-security.service';

@Injectable()
export class HarnessEventJournal {
  constructor(
    private readonly filesystem: HarnessFilesystemStore,
    private readonly security: HarnessSecurityService,
  ) {}

  async append(projectRoot: string, input: HarnessEventV1): Promise<string> {
    const event = HarnessEventV1Schema.parse(input);
    this.security.assertSafeDocument(event, `event:${event.id}`);
    const encoded = JSON.stringify(event);
    if (Buffer.byteLength(encoded, 'utf8') > this.security.maxEventBytes) throw new Error(`Harness event exceeds ${this.security.maxEventBytes} bytes`);
    const month = event.occurredAt.slice(0, 7);
    const relativePath = join('events', `${event.type}s`, month, `${event.id}.json`);
    await this.filesystem.writeJson(projectRoot, relativePath, event, { immutable: true });
    return relativePath.replaceAll('\\', '/');
  }
}
