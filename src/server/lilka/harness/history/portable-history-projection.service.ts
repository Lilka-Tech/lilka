import { randomUUID } from 'node:crypto';
import { lstat, mkdir, open, readFile, rename, rm, unlink } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { Injectable } from '@nestjs/common';
import { PortableDocumentCodec } from '../portable/portable-document.codec';
import { withPortableRootLock } from '../portable/portable-root-lock';
import { type ConversationMetadataWriteGuard, conversationMetadataDigest, PortableConversationMetadataConflict } from './portable-conversation-metadata';
import { PortableHistorySanitizer } from './portable-history-sanitizer.service';
import type { PortableJournalKind, PortableJournalRecord } from './portable-journal.schema';
import { type PortableJournalAppendOptions, PortableJournalService } from './portable-journal.service';

export interface PortableConversationMetadata {
  id: string;
  generation?: number;
  title: string;
  kind?: string;
  summary?: string | null;
  surface: string;
  targetRef?: string | null;
  parentConversationRef?: string | null;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PortableAgencyTaskMetadata {
  id: string;
  generation?: number;
  agencyRef: string;
  agencyVersionRef: string;
  agencyVersionNumber?: number;
  request: string;
  status: 'completed' | 'failed' | 'cancelled';
  startedAt: string;
  finishedAt: string;
  resultSummary?: string | null;
  conversationRef?: string | null;
  parentTaskRef?: string | null;
  outputRefs?: string[];
}

@Injectable()
export class PortableHistoryProjectionService {
  constructor(
    private readonly journals: PortableJournalService,
    private readonly sanitizer: PortableHistorySanitizer,
  ) {}

  withJournalIndex<T>(root: string, relativePath: string, operation: (options: PortableJournalAppendOptions) => Promise<T>): Promise<T> {
    return this.journals.withIndex(root, relativePath, operation);
  }

  async writeConversation(portableRoot: string, input: PortableConversationMetadata): Promise<string> {
    await this.writeConversationRevision(portableRoot, input);
    return `conversations/${this.safeId(input.id)}/conversation.md`;
  }

  async writeConversationRevision(
    portableRoot: string,
    input: PortableConversationMetadata,
    guard?: ConversationMetadataWriteGuard,
    relativeDirectory?: string,
  ): Promise<string | null> {
    const id = this.safeId(input.id);
    const directory = relativeDirectory ?? `conversations/${id}`;
    return this.atomicWrite(portableRoot, `${directory}/conversation.md`, this.markdown('conversation', { ...input }, input.summary ?? ''), guard);
  }

  appendMessage(
    portableRoot: string,
    conversationId: string,
    input: Omit<PortableJournalRecord, 'schemaVersion' | 'contentDigest' | 'kind' | 'aggregateId'>,
    options: PortableJournalAppendOptions = {},
    relativeDirectory?: string,
  ) {
    const id = this.safeId(conversationId);
    return this.append(portableRoot, `${relativeDirectory ?? `conversations/${id}`}/messages.ndjson`, 'message', conversationId, input, options);
  }

  appendConversationTrace(
    portableRoot: string,
    conversationId: string,
    input: Omit<PortableJournalRecord, 'schemaVersion' | 'contentDigest' | 'kind' | 'aggregateId'>,
    options: PortableJournalAppendOptions = {},
    relativeDirectory?: string,
  ) {
    const id = this.safeId(conversationId);
    return this.append(portableRoot, `${relativeDirectory ?? `conversations/${id}`}/traces.ndjson`, 'trace', conversationId, input, options);
  }

  /** Removes a legacy flat child conversation directory after it moved under its parent. */
  async removeConversationDirectory(portableRoot: string, conversationId: string): Promise<void> {
    const id = this.safeId(conversationId);
    const root = resolve(portableRoot);
    const target = resolve(root, 'conversations', id);
    if (!target.startsWith(`${root}${sep}`)) throw new Error(`Portable conversation path escapes root: ${conversationId}`);
    const details = await lstat(target).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!details) return;
    await this.journals.assertNoSymlinkComponents(root, target);
    await withPortableRootLock(dirname(target), () => rm(target, { recursive: true, force: true }), `.${id}.remove.lock`);
  }

  async writeTerminalTask(portableRoot: string, input: PortableAgencyTaskMetadata): Promise<string> {
    const agency = this.safeId(input.agencyRef);
    const task = this.safeId(input.id);
    const path = `agency-tasks/${agency}/${task}.md`;
    await this.atomicWrite(
      portableRoot,
      path,
      this.markdown('agency-task', { ...input }, `# Request\n\n${input.request}\n\n# Result\n\n${input.resultSummary ?? ''}`),
    );
    return path;
  }

  appendTaskEvent(
    portableRoot: string,
    agencyRef: string,
    taskId: string,
    kind: Extract<PortableJournalKind, 'task-comment' | 'task-event' | 'trace' | 'supersession'>,
    input: Omit<PortableJournalRecord, 'schemaVersion' | 'contentDigest' | 'kind' | 'aggregateId'>,
    options: PortableJournalAppendOptions = {},
  ) {
    const agency = this.safeId(agencyRef);
    const task = this.safeId(taskId);
    return this.append(portableRoot, `agency-tasks/${agency}/${task}.ndjson`, kind, taskId, input, options);
  }

  private append(
    root: string,
    path: string,
    kind: PortableJournalKind,
    aggregateId: string,
    input: Omit<PortableJournalRecord, 'schemaVersion' | 'contentDigest' | 'kind' | 'aggregateId'>,
    options: PortableJournalAppendOptions = {},
  ) {
    return this.journals.append(root, path, this.journals.createRecord({ ...input, kind, aggregateId }), options);
  }

  private markdown(resource: string, metadata: Record<string, unknown>, body: string): string {
    const sanitized = this.sanitizer.sanitize(metadata) as Record<string, unknown>;
    const safeMetadata = Object.fromEntries(
      Object.entries(sanitized)
        .filter(([key, value]) => value !== undefined && value !== null && !['request', 'summary', 'resultSummary'].includes(key))
        .sort(([left], [right]) => left.localeCompare(right)),
    );
    const lines = ['---', `lilka-resource: ${resource}`, 'lilka-schema: 1'];
    for (const [key, value] of Object.entries(safeMetadata)) lines.push(`${key}: ${JSON.stringify(value)}`);
    const safeBody = String(this.sanitizer.sanitize(body));
    return `${lines.join('\n')}\n---\n\n${safeBody.trim()}\n`;
  }

  private async atomicWrite(root: string, relativePath: string, source: string, guard?: ConversationMetadataWriteGuard): Promise<string | null> {
    const normalizedRoot = resolve(root);
    const target = resolve(normalizedRoot, relativePath);
    if (!target.startsWith(`${normalizedRoot}${sep}`)) throw new Error(`Portable history path escapes root: ${relativePath}`);
    await this.journals.assertNoSymlinkComponents(normalizedRoot, target);
    await mkdir(dirname(target), { recursive: true });
    await this.journals.assertNoSymlinkComponents(normalizedRoot, target);
    return withPortableRootLock(
      dirname(target),
      async () => {
        await this.journals.assertNoSymlinkComponents(normalizedRoot, target);
        const previous = await readFile(target, 'utf8').catch((error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return null;
          throw error;
        });
        const codec = new PortableDocumentCodec();
        const nextMetadata = codec.parse(source).frontmatter;
        const conversation = nextMetadata['lilka-resource'] === 'conversation';
        const publishedDigest = conversation ? conversationMetadataDigest(nextMetadata) : null;
        if (previous === source) return publishedDigest;
        if (previous) {
          const oldMetadata = codec.parse(previous).frontmatter;
          if (guard) {
            const oldDigest = conversationMetadataDigest(oldMetadata);
            if (oldDigest === publishedDigest) return publishedDigest;
            if (!guard.dirty) return null;
            if (oldDigest !== guard.baselineDigest && conversationMetadataDigest(oldMetadata, false) !== conversationMetadataDigest(nextMetadata, false)) {
              throw new PortableConversationMetadataConflict(oldDigest, `${relativePath} changed since this installation last observed it`);
            }
          }
          const oldRevision = new Date(String(oldMetadata.updatedAt ?? oldMetadata.finishedAt)).valueOf();
          const nextRevision = new Date(String(nextMetadata.updatedAt ?? nextMetadata.finishedAt)).valueOf();
          if (oldRevision > nextRevision) return null;
          if (
            oldRevision === nextRevision &&
            oldMetadata['lilka-resource'] === 'conversation' &&
            ['title', 'kind', 'surface', 'targetRef', 'parentConversationRef', 'archived'].some(
              (key) => (oldMetadata[key] ?? null) !== (nextMetadata[key] ?? null),
            )
          ) {
            throw new PortableConversationMetadataConflict(
              conversationMetadataDigest(oldMetadata),
              `${relativePath} has different content at revision ${String(nextMetadata.updatedAt)}`,
            );
          }
        }
        const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`;
        try {
          const handle = await open(temporary, 'wx', 0o600);
          try {
            await handle.writeFile(source, 'utf8');
            await handle.sync();
          } finally {
            await handle.close();
          }
          await rename(temporary, target);
          return publishedDigest;
        } finally {
          await unlink(temporary).catch(() => undefined);
        }
      },
      `.${relativePath.split('/').at(-1)}.lock`,
    );
  }

  private safeId(value: string): string {
    const id = value.includes(':') ? value.slice(value.indexOf(':') + 1) : value;
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(id) || id === '.' || id === '..') throw new Error(`Unsafe portable resource id: ${value}`);
    return id;
  }
}
