import { createHash } from 'node:crypto';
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

  async append(harnessRoot: string, input: HarnessEventV1): Promise<string> {
    const event = HarnessEventV1Schema.parse(input);
    this.security.assertSafeDocument(event, `event:${event.id}`);
    const encoded = JSON.stringify(event);
    // Conversations are stored as a single mutable snapshot file per
    // conversation (one file == one conversation), so they get a larger budget
    // and overwrite in place. All other event types remain append-only.
    const isConversation = event.type === 'conversation';
    const maxBytes = isConversation ? this.security.maxConversationEventBytes : this.security.maxEventBytes;
    if (Buffer.byteLength(encoded, 'utf8') > maxBytes) throw new Error(`Harness event exceeds ${maxBytes} bytes`);
    const relativePath = isConversation ? this.conversationPath(event) : this.appendOnlyPath(event);
    await this.filesystem.writeJson(harnessRoot, relativePath, event, { immutable: !isConversation });
    return relativePath.replaceAll('\\', '/');
  }

  /** `events/conversations/<conversationId>.json` — one mutable file per conversation. */
  private conversationPath(event: HarnessEventV1): string {
    const conversationId = this.entityId(event);
    return join('events', 'conversations', `${conversationId}.json`);
  }

  /** `events/<type>s/<YYYY-MM>/<eventId>.json` — append-only immutable records. */
  private appendOnlyPath(event: HarnessEventV1): string {
    const month = event.occurredAt.slice(0, 7);
    return join('events', `${event.type}s`, month, `${event.id}.json`);
  }

  /**
   * Derive a stable, collision-free, filesystem-safe id for the per-entity file
   * from the event's `entityRef` (e.g. `conversation:<uuid>`). A readable slug
   * of the raw id is combined with a short hash of the full ref so two refs that
   * only differ in sanitized-away characters (or beyond the length cap) never
   * collapse onto the same `events/conversations/<id>.json` file.
   */
  private entityId(event: HarnessEventV1): string {
    const ref = typeof event.payload.ref === 'string' ? event.payload.ref : event.entityRef;
    const raw = ref.includes(':') ? ref.slice(ref.indexOf(':') + 1) : ref;
    const slug =
      raw
        .replace(/[^A-Za-z0-9._-]/g, '_')
        .replace(/^\.+/, '_')
        .slice(0, 80) || 'conversation';
    const hash = createHash('sha256').update(ref).digest('hex').slice(0, 16);
    return `${slug}-${hash}`;
  }
}
