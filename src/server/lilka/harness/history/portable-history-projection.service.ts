import { createHash } from 'node:crypto';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { Injectable } from '@nestjs/common';
import { PortableHistorySanitizer } from './portable-history-sanitizer.service';
import type { PortableJournalKind, PortableJournalRecord } from './portable-journal.schema';
import { PortableJournalService } from './portable-journal.service';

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

  async writeConversation(portableRoot: string, input: PortableConversationMetadata): Promise<string> {
    const id = this.safeId(input.id);
    const path = `conversations/${id}/conversation.md`;
    await this.atomicWrite(portableRoot, path, this.markdown('conversation', { ...input }, input.summary ?? ''));
    return path;
  }

  appendMessage(portableRoot: string, conversationId: string, input: Omit<PortableJournalRecord, 'schemaVersion' | 'contentDigest' | 'kind' | 'aggregateId'>) {
    const id = this.safeId(conversationId);
    return this.append(portableRoot, `conversations/${id}/messages.ndjson`, 'message', conversationId, input);
  }

  appendConversationTrace(
    portableRoot: string,
    conversationId: string,
    input: Omit<PortableJournalRecord, 'schemaVersion' | 'contentDigest' | 'kind' | 'aggregateId'>,
  ) {
    const id = this.safeId(conversationId);
    return this.append(portableRoot, `conversations/${id}/traces.ndjson`, 'trace', conversationId, input);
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
  ) {
    const agency = this.safeId(agencyRef);
    const task = this.safeId(taskId);
    return this.append(portableRoot, `agency-tasks/${agency}/${task}.ndjson`, kind, taskId, input);
  }

  private append(
    root: string,
    path: string,
    kind: PortableJournalKind,
    aggregateId: string,
    input: Omit<PortableJournalRecord, 'schemaVersion' | 'contentDigest' | 'kind' | 'aggregateId'>,
  ) {
    return this.journals.append(root, path, this.journals.createRecord({ ...input, kind, aggregateId }));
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

  private async atomicWrite(root: string, relativePath: string, source: string): Promise<void> {
    const normalizedRoot = resolve(root);
    const target = resolve(normalizedRoot, relativePath);
    if (!target.startsWith(`${normalizedRoot}${sep}`)) throw new Error(`Portable history path escapes root: ${relativePath}`);
    await mkdir(dirname(target), { recursive: true });
    const temporary = `${target}.${process.pid}.${createHash('sha256').update(source).digest('hex').slice(0, 12)}.tmp`;
    await writeFile(temporary, source, { encoding: 'utf8', mode: 0o600 });
    await rename(temporary, target);
  }

  private safeId(value: string): string {
    const id = value.includes(':') ? value.slice(value.indexOf(':') + 1) : value;
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(id) || id === '.' || id === '..') throw new Error(`Unsafe portable resource id: ${value}`);
    return id;
  }
}
