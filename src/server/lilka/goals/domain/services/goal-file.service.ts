import { randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { ConflictException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableRootResolver } from '@/server/lilka/harness/portable/portable-root-resolver.service';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import {
  GOAL_FILE_NAME,
  GOAL_PROGRESS_HEADING,
  type GoalDocument,
  type GoalProjectLocation,
  type GoalStatus,
  type GoalTurnOutcome,
  type GoalTurnRecord,
  type GoalTurnTrigger,
} from '../types/goal.types';
import { appendGoalAuditEvidence, appendGoalBodySection, formatGoalTurnEntry, parseGoalMarkdown, serializeGoalMarkdown } from './goal-markdown.codec';

@Injectable()
export class GoalFileService {
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(
    @InjectPinoLogger(GoalFileService.name)
    private readonly logger: PinoLogger,
    private readonly filesystem: PortableFilesystem,
    private readonly portableRoots: PortableRootResolver,
  ) {}

  async read(project: GoalProjectLocation, conversationId: string): Promise<GoalDocument | null> {
    const root = await this.resolveRoot(project);
    return this.readAt(root, conversationId);
  }

  private async readAt(root: string, conversationId: string): Promise<GoalDocument | null> {
    const relativePath = this.relativePath(conversationId);
    const source = await this.readSource(root, relativePath);
    if (source === null) return null;
    const document = parseGoalMarkdown(source);
    if (document.conversationId !== conversationId) {
      throw new Error(`Goal file belongs to conversation ${document.conversationId}, not ${conversationId}`);
    }
    return document;
  }

  async create(input: { project: GoalProjectLocation; conversationId: string; objective: string; runId: string }): Promise<GoalDocument> {
    const root = await this.resolveRoot(input.project);
    const relativePath = this.relativePath(input.conversationId);
    return this.serialize(this.queueKey(root, input.conversationId), async () => {
      const source = await this.readSource(root, relativePath);
      const current = source ? parseGoalMarkdown(source) : null;
      if (current && current.status !== 'completed' && current.status !== 'stopped') {
        throw new ConflictException('GOAL_ALREADY_ACTIVE');
      }
      const now = new Date().toISOString();
      const document: GoalDocument = {
        id: randomUUID(),
        conversationId: input.conversationId,
        objective: input.objective.trim(),
        status: 'active',
        completed: false,
        createdAt: now,
        updatedAt: now,
        completedAt: null,
        turns: 0,
        lastRunId: input.runId,
        lastRunTrigger: 'start',
        pauseReason: null,
        lastTurn: null,
        body: GOAL_PROGRESS_HEADING,
      };
      await this.write(root, relativePath, document, source);
      return document;
    });
  }

  markRunStarted(input: { project: GoalProjectLocation; conversationId: string; runId: string; trigger: GoalTurnTrigger }): Promise<GoalDocument | null> {
    return this.mutate(input.project, input.conversationId, (current) => {
      if (!current) return null;
      const now = new Date().toISOString();
      return {
        ...current,
        lastRunId: input.runId,
        lastRunTrigger: input.trigger,
        pauseReason: input.trigger === 'goal' ? null : current.pauseReason,
        updatedAt: now,
      };
    });
  }

  recordTurn(input: {
    project: GoalProjectLocation;
    conversationId: string;
    runId: string;
    status: string;
    trigger: GoalTurnTrigger;
    toolActivity: boolean;
    outcome: GoalTurnOutcome;
    pauseReason?: string | null;
  }): Promise<GoalDocument | null> {
    return this.mutate(input.project, input.conversationId, (current) => {
      if (!current) return null;
      if (current.lastTurn?.runId === input.runId) return current;
      const now = new Date().toISOString();
      const turn: GoalTurnRecord = {
        runId: input.runId,
        at: now,
        status: input.status,
        trigger: input.trigger,
        toolActivity: input.toolActivity,
        outcome: input.outcome,
      };
      const turnNumber = current.turns + 1;
      return {
        ...current,
        turns: turnNumber,
        lastRunId: input.runId,
        lastRunTrigger: input.trigger,
        lastTurn: turn,
        pauseReason: input.pauseReason ?? current.pauseReason,
        updatedAt: now,
        body: appendGoalBodySection(current.body, formatGoalTurnEntry(turn, turnNumber)),
      };
    });
  }

  updateStatus(input: {
    project: GoalProjectLocation;
    conversationId: string;
    status: GoalStatus;
    reason?: string | null;
    evidence?: string | null;
  }): Promise<GoalDocument | null> {
    return this.mutate(input.project, input.conversationId, (current) => {
      if (!current) return null;
      const now = new Date().toISOString();
      const completed = input.status === 'completed';
      const pauseReason = completed || input.status === 'active' ? null : (input.reason ?? current.pauseReason ?? null);
      const next: GoalDocument = {
        ...current,
        status: input.status,
        completed,
        completedAt: completed ? (current.completedAt ?? now) : null,
        pauseReason,
        updatedAt: now,
        body: input.evidence?.trim() ? appendGoalAuditEvidence(current.body, { at: now, status: input.status, evidence: input.evidence }) : current.body,
      };
      return next;
    });
  }

  async clear(project: GoalProjectLocation, conversationId: string): Promise<boolean> {
    const root = await this.resolveRoot(project);
    const relativePath = this.relativePath(conversationId);
    return this.serialize(this.queueKey(root, conversationId), async () => {
      try {
        await this.filesystem.remove(root, relativePath);
        return true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
        throw error;
      }
    });
  }

  async list(project: GoalProjectLocation, status?: GoalStatus): Promise<GoalDocument[]> {
    const root = await this.resolveRoot(project);
    const conversationsDirectory = join(root, 'conversations');
    const entries = await readdir(conversationsDirectory, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    const documents: GoalDocument[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const conversationId = entry.name;
      try {
        UuidSchema.parse(conversationId);
        const document = await this.readAt(root, conversationId);
        if (document && (!status || document.status === status)) documents.push(document);
      } catch (error) {
        this.logger.warn(`Skipping invalid goal file for conversation ${conversationId}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return documents.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }

  private async mutate(
    project: GoalProjectLocation,
    conversationId: string,
    apply: (current: GoalDocument | null) => GoalDocument | null,
  ): Promise<GoalDocument | null> {
    const root = await this.resolveRoot(project);
    const relativePath = this.relativePath(conversationId);
    return this.serialize(this.queueKey(root, conversationId), async () => {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const source = await this.readSource(root, relativePath);
        const current = source ? parseGoalMarkdown(source) : null;
        const next = apply(current);
        if (!next) return null;
        try {
          await this.write(root, relativePath, next, source);
          return next;
        } catch (error) {
          if (attempt > 0 || !(error instanceof Error) || !error.message.includes('changed during publication')) throw error;
        }
      }
      throw new Error(`Goal file could not be updated because it changed concurrently: ${relativePath}`);
    });
  }

  private async write(root: string, relativePath: string, document: GoalDocument, existingSource: string | null): Promise<void> {
    const source = serializeGoalMarkdown(document, existingSource);
    await this.filesystem.writeTextAtomic(root, relativePath, source, { expectedText: existingSource });
  }

  private async readSource(root: string, relativePath: string): Promise<string | null> {
    try {
      return await this.filesystem.readText(root, relativePath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  private async resolveRoot(project: GoalProjectLocation): Promise<string> {
    const resolved = await this.portableRoots.resolveForProject({
      localFolderPath: project.localFolderPath ?? null,
      harnessRepositoryPath: project.harnessRepositoryPath ?? null,
    });
    return resolved.root;
  }

  private relativePath(conversationId: string): string {
    UuidSchema.parse(conversationId);
    return posix.join('conversations', conversationId, GOAL_FILE_NAME);
  }

  private queueKey(root: string, conversationId: string): string {
    return `${root}\0${conversationId}`;
  }

  private serialize<T>(key: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(key) ?? Promise.resolve();
    const next = previous.then(operation, operation);
    const tail = next
      .catch(() => undefined)
      .finally(() => {
        if (this.queues.get(key) === tail) this.queues.delete(key);
      });
    this.queues.set(key, tail);
    return next;
  }
}
