import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { HistoryLilkaSourceService } from '@/server/lilka/memories/domain/services/history-lilka-source.service';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';

it('persists a tied-timestamp cursor and reaches records beyond the first thousand', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [HistorySourceEntity, HistorySettingEntity],
    synchronize: true,
  }).initialize();
  try {
    const principalId = randomUUID();
    const date = new Date();
    const setting = await db.getRepository(HistorySettingEntity).save({
      principalId,
      deviceId: randomUUID(),
      scopeType: 'user',
      scopeId: principalId,
      chroniclesEnabled: true,
      policy: HistoryPolicySchema.parse({}),
      rules: [],
      version: 1,
      enabledAfter: date,
    });
    const records = Array.from({ length: 1001 }, (_, index) => ({
      id: String(index).padStart(6, '0'),
      createdAt: date,
      role: 'user',
      content: `Fact ${index}`,
    }));
    const query = (rows: typeof records) => {
      let cursorId = '';
      let limit = 0;
      const builder = {
        leftJoinAndSelect: () => builder,
        where: () => builder,
        orderBy: () => builder,
        addOrderBy: () => builder,
        andWhere: (sql: string, params: any) => {
          if (sql.includes('cursorDate')) {
            expect(params.cursorDate).toEqual(date);
            cursorId = params.cursorId;
          }
          return builder;
        },
        take: (value: number) => {
          limit = value;
          return builder;
        },
        getMany: async () => rows.filter((row) => row.id > cursorId).slice(0, limit),
      };
      return builder;
    };
    const facade = {
      getRepository: (entity: any) =>
        entity === MessageEntity
          ? { createQueryBuilder: () => query(records) }
          : entity === TaskEntity
            ? { createQueryBuilder: () => query([]) }
            : db.getRepository(entity),
    };
    const history = { setting: async () => db.getRepository(HistorySettingEntity).findOneByOrFail({ id: setting.id }) };
    const files = { write: async () => {}, remove: async () => {} };
    const first = new HistoryLilkaSourceService(facade as any, history as any, files as any);
    expect(await first.collect()).toBe(1000);
    const resumed = new HistoryLilkaSourceService(facade as any, history as any, files as any);
    expect(await resumed.collect()).toBe(1);
    expect(await resumed.collect()).toBe(0);
    expect(await db.getRepository(HistorySourceEntity).count()).toBe(1001);
    expect((await history.setting()).collectionCursor?.message?.id).toBe('001000');
  } finally {
    await db.destroy();
  }
});
