import { describe, expect, it } from 'bun:test';
import { ConversationGenerationBootstrapService } from '@/server/lilka/messages/domain/services/conversation-generation-bootstrap.service';
import { CONVERSATION_INTERRUPTED_BY_RESTART_MESSAGE } from '@/server/lilka/messages/domain/services/conversation-orphan.helper';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ConversationGenerationBootstrapService', () => {
  it('marks orphaned pending and running runs as error after restart', async () => {
    const rows = [
      { id: 'run-1', status: 'running', error: null },
      { id: 'run-2', status: 'pending', error: null },
    ];
    const updates: Array<{ id: string; data: Record<string, unknown> }> = [];
    const repo = {
      findByStatuses: async () => rows,
      update: async (id: string, data: Record<string, unknown>) => {
        updates.push({ id, data });
        return { id, ...data };
      },
    };

    const service = new ConversationGenerationBootstrapService(createPinoLoggerMock() as any, repo as any);
    await service.runPostListenBootstrap();

    expect(updates).toHaveLength(2);
    expect(updates.every((item) => item.data.status === 'error')).toBe(true);
    expect(updates.every((item) => item.data.error === CONVERSATION_INTERRUPTED_BY_RESTART_MESSAGE)).toBe(true);
    expect(updates.every((item) => item.data.errorCode === 'runtime_restart' && item.data.canResend === true)).toBe(true);
  });

  it('adds interruption columns before querying legacy generation runs', async () => {
    const queries: string[] = [];
    const dataSource = {
      query: async (sql: string) => {
        queries.push(sql);
        return sql.startsWith('PRAGMA') ? [{ name: 'id' }, { name: 'status' }] : [];
      },
    };
    const repo = { findByStatuses: async () => [], update: async () => null };

    await new ConversationGenerationBootstrapService(createPinoLoggerMock() as any, repo as any, dataSource as any).runPostListenBootstrap();

    expect(queries.some((query) => query.includes('ADD COLUMN "errorCode"'))).toBe(true);
    expect(queries.some((query) => query.includes('ADD COLUMN "canResend"'))).toBe(true);
    expect(queries.some((query) => query.includes('ADD COLUMN "interruptedBackend"'))).toBe(true);
    expect(queries.some((query) => query.includes('ADD COLUMN "interruptionTimeoutMs"'))).toBe(true);
  });
});
