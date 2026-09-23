import { createHash, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { HistorySettingEntity } from '../entities/history-setting.entity';
import { HistorySourceEntity } from '../entities/history-source.entity';
import { HistoryService } from './history.service';
import { HistoryPrivateStorageService } from './history-private-storage.service';

/** Only explicitly attributed Lilka records enter personal Chronicles. Legacy ownerless records stay out. */
@Injectable()
export class HistoryLilkaSourceService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly history: HistoryService,
    private readonly files: HistoryPrivateStorageService,
  ) {}

  async projectForGenerationRun(generationRunId: string): Promise<string> {
    const principalId = await this.history.principal();
    const userMessage = await this.db
      .getRepository(MessageEntity)
      .createQueryBuilder('message')
      .leftJoinAndSelect('message.conversation', 'conversation')
      .where('message.generationRunId = :generationRunId AND message.actorUserId = :principalId AND message.role = :role', {
        generationRunId,
        principalId,
        role: 'user',
      })
      .orderBy('message.createdAt', 'ASC')
      .getOne();
    const projectId = userMessage?.conversation?.projectId;
    if (!projectId) throw new Error('HOOK_MEMORY_PROJECT_REQUIRED');
    await this.history.assertProject(projectId, principalId);
    return projectId;
  }

  /** Admit only messages from one completed conversation turn. This path does
   * not depend on Chronicle collection or advance its cursor. */
  async collectGenerationRun(generationRunId: string, projectId?: string): Promise<HistorySourceEntity[]> {
    const setting = await this.history.setting(projectId);
    const messages = await this.db
      .getRepository(MessageEntity)
      .createQueryBuilder('message')
      .leftJoinAndSelect('message.conversation', 'conversation')
      .where('message.generationRunId = :generationRunId AND message.actorUserId = :principal AND message.contextExcluded = 0', {
        generationRunId,
        principal: setting.principalId,
      })
      .andWhere(projectId ? 'conversation.projectId = :projectId' : '1 = 1', { projectId })
      .orderBy('message.createdAt', 'ASC')
      .addOrderBy('message.id', 'ASC')
      .getMany();
    if (!messages.some((message) => message.role === 'assistant')) throw new Error('HOOK_MEMORY_COMPLETED_TURN_REQUIRED');
    if (!messages.some((message) => message.role === 'user')) throw new Error('HOOK_MEMORY_USER_TURN_REQUIRED');
    if (new Set(messages.map((message) => message.conversationId)).size !== 1) throw new Error('HOOK_MEMORY_RUN_AMBIGUOUS');
    const admitted: HistorySourceEntity[] = [];
    for (const message of messages.filter((candidate) => !candidate.taskId)) {
      const current = await this.history.setting(projectId);
      if (current.principalId !== setting.principalId || current.version !== setting.version) throw new Error('HOOK_MEMORY_AUTHORIZATION_CHANGED');
      const source = await this.persistRunMessage(message, setting);
      if (source) admitted.push(source);
    }
    return admitted;
  }

  private async persistRunMessage(message: MessageEntity, setting: HistorySettingEntity): Promise<HistorySourceEntity | null> {
    const content = { conversationId: message.conversationId, messageId: message.id, role: message.role, content: message.content };
    const body = JSON.stringify(content);
    if (body.length > 100_000) return null;
    const hash = createHash('sha256').update(body).digest('hex');
    const sourceKey = `message:${message.id}:${hash}`;
    const repo = this.db.getRepository(HistorySourceEntity);
    const existing = await repo.findOneBy({ principalId: setting.principalId, deviceId: setting.deviceId, sourceKey });
    if (existing) return existing;
    const id = randomUUID();
    const textPath = `${id}.events.json`;
    await this.files.write(setting.principalId, textPath, content);
    try {
      const date = message.createdAt;
      const localDate = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      return await repo.save(
        repo.create({
          id,
          principalId: setting.principalId,
          deviceId: setting.deviceId,
          sourceKey,
          kind: 'conversation',
          projectId: message.conversation?.projectId ?? null,
          policyVersion: setting.version,
          hash,
          textHash: hash,
          observedAt: date,
          localDate,
          textPath,
          screenshotPath: null,
          byteSize: Buffer.byteLength(body),
          screenshotBytes: 0,
          state: 'available',
        }),
      );
    } catch (error) {
      await this.files.remove(setting.principalId, textPath);
      throw error;
    }
  }

  async collect(projectId?: string): Promise<number> {
    const setting = await this.history.setting(projectId);
    if (!setting.chroniclesEnabled) return 0;
    const messageQuery = this.db
      .getRepository(MessageEntity)
      .createQueryBuilder('message')
      .leftJoinAndSelect('message.conversation', 'conversation')
      .where('message.actorUserId = :principal AND message.createdAt >= :after AND message.contextExcluded = 0', {
        principal: setting.principalId,
        after: setting.chroniclesEnabledAfter ?? setting.enabledAfter,
      })
      .andWhere(projectId ? 'conversation.projectId = :projectId' : '1 = 1', { projectId })
      .orderBy('message.createdAt', 'ASC')
      .addOrderBy('message.id', 'ASC')
      .take(1000);
    if (setting.collectionCursor?.message) {
      const cursor = setting.collectionCursor.message;
      messageQuery.andWhere('(message.createdAt > :cursorDate OR (message.createdAt = :cursorDate AND message.id > :cursorId))', {
        cursorDate: new Date(cursor.at),
        cursorId: cursor.id,
      });
    }
    const messages = await messageQuery.getMany();
    const taskQuery = this.db
      .getRepository(TaskEntity)
      .createQueryBuilder('task')
      .where('task.userProfileId = :principal AND task.updatedAt >= :after AND task.status IN (:...states)', {
        principal: setting.principalId,
        after: setting.chroniclesEnabledAfter ?? setting.enabledAfter,
        states: ['completed', 'failed', 'cancelled'],
      })
      .andWhere(projectId ? 'task.projectId = :projectId' : '1 = 1', { projectId })
      .orderBy('task.updatedAt', 'ASC')
      .addOrderBy('task.id', 'ASC')
      .take(1000);
    if (setting.collectionCursor?.task) {
      const cursor = setting.collectionCursor.task;
      taskQuery.andWhere('(task.updatedAt > :cursorDate OR (task.updatedAt = :cursorDate AND task.id > :cursorId))', {
        cursorDate: new Date(cursor.at),
        cursorId: cursor.id,
      });
    }
    const tasks = await taskQuery.getMany();
    const records = [
      ...messages
        .filter((message) => !message.taskId)
        .map((message) => ({
          key: `message:${message.id}`,
          kind: 'conversation' as const,
          projectId: message.conversation?.projectId ?? null,
          observedAt: message.createdAt,
          content: { conversationId: message.conversationId, messageId: message.id, role: message.role, content: message.content },
        })),
      ...tasks
        .filter((task) => !task.triggerExecution?.curation)
        .map((task) => ({
          key: `task:${task.id}`,
          kind: 'execution' as const,
          projectId: task.projectId ?? null,
          observedAt: task.updatedAt,
          content: { taskId: task.id, status: task.status, output: task.output, terminalOutcome: task.terminalOutcome },
        })),
    ];
    let count = 0;
    for (const record of records) {
      const current = await this.history.setting(projectId);
      if (current.principalId !== setting.principalId || current.version !== setting.version || !current.chroniclesEnabled)
        throw new Error('Structured source authorization changed');
      const body = JSON.stringify(record.content);
      if (body.length > 100_000) continue;
      const hash = createHash('sha256').update(body).digest('hex');
      const sourceKey = `${record.key}:${hash}`;
      const repo = this.db.getRepository(HistorySourceEntity);
      if (await repo.findOneBy({ principalId: setting.principalId, deviceId: setting.deviceId, sourceKey })) continue;
      if (record.projectId) {
        try {
          await this.history.assertProject(record.projectId, setting.principalId);
        } catch {
          continue;
        }
      }
      const id = randomUUID();
      const textPath = `${id}.events.json`;
      await this.files.write(setting.principalId, textPath, record.content);
      try {
        const date = record.observedAt;
        const localDate = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
        await repo.save({
          id,
          principalId: setting.principalId,
          deviceId: setting.deviceId,
          sourceKey,
          createdAt: new Date(),
          kind: record.kind,
          projectId: record.projectId,
          policyVersion: setting.version,
          hash,
          textHash: hash,
          observedAt: date,
          localDate,
          textPath,
          screenshotPath: null,
          byteSize: Buffer.byteLength(body),
          screenshotBytes: 0,
          state: 'available',
        });
        count++;
      } catch (error) {
        await this.files.remove(setting.principalId, textPath);
        throw error;
      }
    }
    const lastMessage = messages.at(-1);
    const lastTask = tasks.at(-1);
    const updated = await this.db.getRepository(HistorySettingEntity).update(
      { id: setting.id, version: setting.version },
      {
        collectionCursor: {
          ...setting.collectionCursor,
          ...(lastMessage ? { message: { at: lastMessage.createdAt.toISOString(), id: lastMessage.id } } : {}),
          ...(lastTask ? { task: { at: lastTask.updatedAt.toISOString(), id: lastTask.id } } : {}),
        },
      },
    );
    if (updated.affected !== 1) throw new Error('Structured source policy changed before checkpoint');
    return count;
  }
}
