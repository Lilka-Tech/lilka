import { describe, expect, it } from 'bun:test';
import { FireWebhookTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-webhook-trigger.use-case';

const loggerStub = { info: () => {} } as any;

describe('FireWebhookTriggerUseCase', () => {
  it('creates an agency task from an active webhook trigger', async () => {
    let createdTask: any;
    const useCase = new FireWebhookTriggerUseCase(
      loggerStub,
      {
        findByWebhookSlug: async () => ({
          id: 'trigger-1',
          type: 'webhook' as any,
          name: 'Deploy',
          agencyId: 'agency-1',
          isActive: true,
          webhookSecret: 'secret',
        }),
      } as any,
      {
        createAgencyTask: async (agencyId: string, input: string) => {
          createdTask = { type: 'agency' as any, agencyId, input };
          return [{ id: 'task-1' }, null];
        },
      } as any,
    );

    const result = await useCase.execute('deploy', { ref: 'main' }, 'secret');

    expect(result).toEqual({ accepted: true, triggerId: 'trigger-1', taskId: 'task-1' });
    expect(createdTask.type).toBe('agency');
    expect(createdTask.agencyId).toBe('agency-1');
    expect(createdTask.input).toContain('"ref": "main"');
  });

  it('rejects invalid webhook secrets', async () => {
    const useCase = new FireWebhookTriggerUseCase(
      loggerStub,
      {
        findByWebhookSlug: async () => ({
          id: 'trigger-1',
          type: 'webhook' as any,
          agencyId: 'agency-1',
          isActive: true,
          webhookSecret: 'secret',
        }),
      } as any,
      { createAgencyTask: async () => [{ id: 'task-1' }, null] } as any,
    );

    await expect(useCase.execute('deploy', {}, 'wrong')).rejects.toThrow('Invalid webhook secret');
  });
});
