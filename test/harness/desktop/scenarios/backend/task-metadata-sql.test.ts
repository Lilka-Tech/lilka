import { expect, test } from 'bun:test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { DataSource, EntitySchema, getMetadataArgsStorage } from 'typeorm';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TaskMetadataListResponseSchema } from '@/server/lilka/tasks/inbound/dtos/task.dto';
import { toTaskListResponse } from '@/server/lilka/tasks/inbound/mappers/task-response.mapper';
import { TaskRepositoryAdapter } from '@/server/lilka/tasks/outbound/adapters/task.repository.adapter';

test('U09 SQL metadata never hydrates giant task fields and preserves task identity/status/date and ownership scope', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('PRIVATE_HARNESS_REQUIRED');
  const root = path.join(process.env.LILKA_DATA_DIR, `task-meta-${crypto.randomUUID()}`);
  await mkdir(root, { recursive: true });
  const columns = Object.fromEntries(
    getMetadataArgsStorage()
      .columns.filter((column) => column.target === TaskEntity)
      .map((column) => [
        column.propertyName,
        { ...column.options, ...(column.mode === 'createDate' ? { createDate: true } : {}), ...(column.mode === 'updateDate' ? { updateDate: true } : {}) },
      ]),
  );
  const schema = new EntitySchema<TaskEntity>({ name: 'TaskEntity', target: TaskEntity, tableName: 'task_entity', columns: columns as any });
  const db = await new DataSource({ type: 'sqlite', database: path.join(root, 'tasks.db'), entities: [schema], synchronize: true }).initialize();
  try {
    const repo = db.getRepository(TaskEntity);
    const adapter = new TaskRepositoryAdapter({ debug() {} } as any, repo);
    const agency = '10000000-0000-4000-8000-000000000001';
    const giant = '🔬secret-result'.repeat(100000);
    const rows = Array.from({ length: 55 }, (_, index) => ({
      id: `20000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      type: 'agency',
      status: index === 54 ? 'completed' : 'running',
      input: giant,
      output: giant,
      agencyId: agency,
      projectId: 'workspace-a',
      stepExecutions: [{ stepId: 'step1', stepName: 'Step', status: 'completed', input: giant, output: giant }],
      createdAt: new Date('2026-10-21T10:00:00Z'),
    }));
    await repo.save(rows as any);
    await repo.save({
      id: '30000000-0000-4000-8000-000000000001',
      type: 'agency',
      status: 'completed',
      agencyId: 'other',
      projectId: 'workspace-b',
      input: 'foreign',
      stepExecutions: [{ agencyId: agency }],
    } as any);
    const metadata = await adapter.findMetadataByAgencyWorkspace(agency, 200);
    expect(metadata).toHaveLength(50);
    expect(metadata.every((row) => row.task.projectId === 'workspace-a')).toBe(true);
    expect(metadata.every((row) => row.task.stepExecutions == null)).toBe(true);
    expect(Buffer.byteLength(JSON.stringify(metadata))).toBeLessThan(1024 * 1024);
    expect(metadata[0].originalBytes).toBeGreaterThan(Buffer.byteLength(giant));
    const detail = await adapter.findMetadataById(rows[54].id);
    expect(detail?.status).toBe('completed');
    expect(detail?.createdAt.toISOString()).toBe('2026-10-21T10:00:00.000Z');
    expect(detail?.output).toBeNull();
    const response = metadata.map((row) => ({
      ...toTaskListResponse([row.task])[0],
      presentation: { detailAvailable: true, originalBytes: row.originalBytes, taskId: row.task.id },
    }));
    expect(TaskMetadataListResponseSchema.safeParse(response).success).toBe(true);
    expect((await repo.findOneByOrFail({ id: rows[54].id })).output).toBe(giant);
  } finally {
    await db.destroy();
  }
});
