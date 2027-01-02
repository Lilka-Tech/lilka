import { describe, expect, it, mock } from 'bun:test';
import { CreateNotificationUseCase } from '@/server/lilka/notifications/domain/use-cases/create-notification.use-case';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';

const defaultPrefs = {
  taskCompleted: true,
  taskFailed: true,
  triggerFailed: true,
  agentMessage: true,
  evalProposal: true,
  autoApplyEvalPolicy: 'off',
  agencyCompleted: true,
  taskReportReady: true,
};

describe('CreateNotificationUseCase — EVAL_AWAITING_APPROVAL', () => {
  it('always creates notification for EVAL_AWAITING_APPROVAL even when improvementProposal is disabled', async () => {
    const created = { id: 'n-await', title: 'Proposta aguarda aprovação', type: NotificationType.EVAL_AWAITING_APPROVAL };
    const repository = { create: mock(() => Promise.resolve(created)) } as any;
    const getPreferences = {
      execute: mock(() => Promise.resolve({ ...defaultPrefs, evalProposal: false })),
    } as any;
    const useCase = new CreateNotificationUseCase(repository, getPreferences);

    const result = await useCase.execute({
      type: NotificationType.EVAL_AWAITING_APPROVAL,
      title: 'Proposta aguarda aprovação',
      metadata: { proposalId: 'p-1', projectId: 'proj-1' },
    });

    expect(repository.create).toHaveBeenCalled();
    expect(result).toEqual(created);
  });

  it('still creates notification for EVAL_AWAITING_APPROVAL when ALL notification prefs are disabled', async () => {
    const created = { id: 'n-await-2', title: 'Test', type: NotificationType.EVAL_AWAITING_APPROVAL };
    const repository = { create: mock(() => Promise.resolve(created)) } as any;
    const allDisabled = {
      taskCompleted: false,
      taskFailed: false,
      triggerFailed: false,
      agentMessage: false,
      evalProposal: false,
      autoApplyEvalPolicy: 'off',
      agencyCompleted: false,
      taskReportReady: false,
    };
    const getPreferences = {
      execute: mock(() => Promise.resolve(allDisabled)),
    } as any;
    const useCase = new CreateNotificationUseCase(repository, getPreferences);

    const result = await useCase.execute({
      type: NotificationType.EVAL_AWAITING_APPROVAL,
      title: 'Test',
    });

    expect(repository.create).toHaveBeenCalled();
    expect(result).toEqual(created);
  });
});
