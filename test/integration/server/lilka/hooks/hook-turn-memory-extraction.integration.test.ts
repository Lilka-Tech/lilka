import 'reflect-metadata';
import { describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { CurationBatchService } from '@/server/lilka/memories/domain/services/curation-batch.service';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';
import { HistoryLilkaSourceService } from '@/server/lilka/memories/domain/services/history-lilka-source.service';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';

describe('post-turn memory source admission', () => {
  it('persists only a completed generation run, keeps explicit User and Project scopes, and is idempotent', async () => {
    const db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [HistorySettingEntity, HistorySourceEntity, CurationBatchEntity],
    }).initialize();
    try {
      const principalId = randomUUID();
      const projectId = randomUUID();
      const runId = randomUUID();
      const otherRunId = randomUUID();
      const conversationId = randomUUID();
      const settings = db.getRepository(HistorySettingEntity);
      const userSetting = await settings.save({
        principalId,
        deviceId: randomUUID(),
        scopeType: 'user',
        scopeId: principalId,
        policy: HistoryPolicySchema.parse({}),
        rules: [],
        version: 1,
        enabledAfter: new Date(0),
        chroniclesEnabled: false,
      });
      const projectSetting = await settings.save({
        principalId,
        deviceId: randomUUID(),
        scopeType: 'project',
        scopeId: projectId,
        policy: HistoryPolicySchema.parse({}),
        rules: [],
        version: 1,
        enabledAfter: new Date(0),
        chroniclesEnabled: false,
      });
      const messages = [
        {
          id: randomUUID(),
          generationRunId: runId,
          actorUserId: principalId,
          role: 'user',
          content: 'remember Ada likes tea',
          conversationId,
          conversation: { projectId },
          createdAt: new Date(),
          contextExcluded: false,
          taskId: null,
        },
        {
          id: randomUUID(),
          generationRunId: runId,
          actorUserId: principalId,
          role: 'assistant',
          content: 'I will remember that.',
          conversationId,
          conversation: { projectId },
          createdAt: new Date(),
          contextExcluded: false,
          taskId: null,
        },
        {
          id: randomUUID(),
          generationRunId: otherRunId,
          actorUserId: principalId,
          role: 'user',
          content: 'unrelated',
          conversationId: randomUUID(),
          conversation: { projectId },
          createdAt: new Date(),
          contextExcluded: false,
          taskId: null,
        },
      ];
      const query = () => {
        let run = '';
        let principal = '';
        let project: string | undefined;
        const builder = {
          leftJoinAndSelect: () => builder,
          where: (_sql: string, params: { generationRunId: string; principal?: string; principalId?: string }) => {
            run = params.generationRunId;
            principal = params.principal ?? params.principalId ?? '';
            return builder;
          },
          andWhere: (_sql: string, params: { projectId?: string }) => {
            project = params.projectId;
            return builder;
          },
          orderBy: () => builder,
          addOrderBy: () => builder,
          getMany: async () =>
            messages.filter(
              (message) => message.generationRunId === run && message.actorUserId === principal && (!project || message.conversation.projectId === project),
            ),
          getOne: async () =>
            messages.find((message) => message.generationRunId === run && message.actorUserId === principal && message.role === 'user') ?? null,
        };
        return builder;
      };
      const facade = { getRepository: (entity: unknown) => (entity === MessageEntity ? { createQueryBuilder: query } : db.getRepository(entity as never)) };
      const history = {
        principal: async () => principalId,
        assertProject: async (id: string) => {
          if (id !== projectId) throw new Error('project not owned');
        },
        setting: async (scope?: string) => settings.findOneByOrFail({ id: scope ? projectSetting.id : userSetting.id }),
      };
      const stored = new Map<string, unknown>();
      const files = {
        write: async (_principal: string, path: string, content: unknown) => {
          stored.set(path, content);
        },
        remove: async (_principal: string, path: string) => {
          stored.delete(path);
        },
      };
      const collector = new HistoryLilkaSourceService(facade as never, history as never, files as never);
      const first = await collector.collectGenerationRun(runId, projectId);
      expect(first).toHaveLength(2);
      expect(first.every((source) => source.projectId === projectId && source.principalId === principalId)).toBe(true);
      expect(stored.get(first[0]!.textPath)).toMatchObject({ content: 'remember Ada likes tea' });
      expect(await collector.collectGenerationRun(runId, projectId)).toEqual(first);
      expect(await db.getRepository(HistorySourceEntity).count()).toBe(2);
      expect((await collector.collectGenerationRun(runId)).map((source) => source.id).sort()).not.toEqual(first.map((source) => source.id).sort());
      expect(await db.getRepository(HistorySourceEntity).count()).toBe(4);
      const unavailableRuntime = { get: () => ({ resolveInstalled: () => null }) };
      const curation = new HistoryCurationService(
        db,
        { ...history, expire: async () => 0 } as never,
        new CurationBatchService(db),
        unavailableRuntime as never,
        collector,
      );
      await expect(curation.runGenerationMemory(runId, 'project')).rejects.toThrow('CURATION_DEPENDENCIES_UNAVAILABLE');
      const batches = await db.getRepository(CurationBatchEntity).find();
      expect(batches).toHaveLength(1);
      expect(batches[0]!.purpose).toBe('memory');
      expect(batches[0]!.authority.target).toEqual({ type: 'project', id: projectId });
      expect(batches[0]!.sources.map((source) => source.id).sort()).toEqual(first.map((source) => source.id).sort());
      await expect(collector.collectGenerationRun(otherRunId, projectId)).rejects.toThrow('HOOK_MEMORY_COMPLETED_TURN_REQUIRED');
    } finally {
      await db.destroy();
    }
  });
});
