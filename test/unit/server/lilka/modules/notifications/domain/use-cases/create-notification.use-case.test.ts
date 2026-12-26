import { describe, expect, it, mock } from 'bun:test';
import { CreateNotificationUseCase } from '@/server/lilka/notifications/domain/use-cases/create-notification.use-case';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';

const defaultPrefs = {
  taskCompleted: true,
  taskFailed: true,
  triggerFailed: true,
  agentMessage: true,
  conversationReply: true,
  needsAttention: true,
  improvementProposal: true,
  autoApplyImprovementProposals: false,
  agencyCompleted: true,
  agencyFailed: true,
  taskReportReady: true,
};

describe('CreateNotificationUseCase', () => {
  it('creates a notification when the type is enabled in preferences', async () => {
    const created = { id: 'n-1', title: 'Done', type: NotificationType.TASK_COMPLETED };
    const repository = { create: mock(() => Promise.resolve(created)) } as any;
    const getPreferences = {
      execute: mock(() => Promise.resolve(defaultPrefs)),
    } as any;
    const useCase = new CreateNotificationUseCase(repository, getPreferences);

    const result = await useCase.execute({ type: NotificationType.TASK_COMPLETED, title: 'Done' });

    expect(repository.create).toHaveBeenCalledWith({ type: NotificationType.TASK_COMPLETED, title: 'Done' });
    expect(result).toEqual(created);
  });

  it('returns null when the notification type is disabled', async () => {
    const repository = { create: mock(() => Promise.resolve(null)) } as any;
    const getPreferences = {
      execute: mock(() => Promise.resolve({ ...defaultPrefs, taskCompleted: false })),
    } as any;
    const useCase = new CreateNotificationUseCase(repository, getPreferences);

    const result = await useCase.execute({ type: NotificationType.TASK_COMPLETED, title: 'Done' });

    expect(repository.create).not.toHaveBeenCalled();
    expect(result).toBeNull();
  });

  it('respects agentMessage preference', async () => {
    const repository = { create: mock(() => Promise.resolve(null)) } as any;
    const getPreferences = {
      execute: mock(() => Promise.resolve({ ...defaultPrefs, agentMessage: false })),
    } as any;
    const useCase = new CreateNotificationUseCase(repository, getPreferences);

    const result = await useCase.execute({ type: NotificationType.AGENT_MESSAGE, title: 'Hi' });

    expect(repository.create).not.toHaveBeenCalled();
    expect(result).toBeNull();
  });

  it('respects improvementProposal preference', async () => {
    const created = { id: 'n-2', title: 'Improve', type: NotificationType.IMPROVEMENT_PROPOSAL };
    const repository = { create: mock(() => Promise.resolve(created)) } as any;
    const getPreferences = {
      execute: mock(() => Promise.resolve(defaultPrefs)),
    } as any;
    const useCase = new CreateNotificationUseCase(repository, getPreferences);

    const result = await useCase.execute({
      type: NotificationType.IMPROVEMENT_PROPOSAL,
      title: 'Improve',
      description: 'Add a lint skill',
    });

    expect(repository.create).toHaveBeenCalledWith({
      type: NotificationType.IMPROVEMENT_PROPOSAL,
      title: 'Improve',
      description: 'Add a lint skill',
    });
    expect(result).toEqual(created);
  });

  it('respects agencyCompleted preference', async () => {
    const created = { id: 'n-3', title: 'Agency done', type: NotificationType.AGENCY_COMPLETED };
    const repository = { create: mock(() => Promise.resolve(created)) } as any;
    const getPreferences = {
      execute: mock(() => Promise.resolve({ ...defaultPrefs, agencyCompleted: false })),
    } as any;
    const useCase = new CreateNotificationUseCase(repository, getPreferences);

    const result = await useCase.execute({ type: NotificationType.AGENCY_COMPLETED, title: 'Agency done' });

    expect(repository.create).not.toHaveBeenCalled();
    expect(result).toBeNull();
  });

  it('respects taskReportReady preference', async () => {
    const repository = { create: mock(() => Promise.resolve(null)) } as any;
    const getPreferences = {
      execute: mock(() => Promise.resolve({ ...defaultPrefs, taskReportReady: false })),
    } as any;
    const useCase = new CreateNotificationUseCase(repository, getPreferences);

    const result = await useCase.execute({ type: NotificationType.TASK_REPORT_READY, title: 'Relatório pronto' });

    expect(repository.create).not.toHaveBeenCalled();
    expect(result).toBeNull();
  });

  it('respects conversationReply preference', async () => {
    const repository = { create: mock(() => Promise.resolve(null)) } as any;
    const getPreferences = {
      execute: mock(() => Promise.resolve({ ...defaultPrefs, conversationReply: false })),
    } as any;
    const useCase = new CreateNotificationUseCase(repository, getPreferences);

    const result = await useCase.execute({ type: NotificationType.CONVERSATION_REPLY, title: 'Agent finished' });

    expect(repository.create).not.toHaveBeenCalled();
    expect(result).toBeNull();
  });

  it('respects needsAttention preference', async () => {
    const repository = { create: mock(() => Promise.resolve(null)) } as any;
    const getPreferences = {
      execute: mock(() => Promise.resolve({ ...defaultPrefs, needsAttention: false })),
    } as any;
    const useCase = new CreateNotificationUseCase(repository, getPreferences);

    const result = await useCase.execute({ type: NotificationType.NEEDS_ATTENTION, title: 'Needs approval' });

    expect(repository.create).not.toHaveBeenCalled();
    expect(result).toBeNull();
  });

  it('respects agencyFailed preference', async () => {
    const repository = { create: mock(() => Promise.resolve(null)) } as any;
    const getPreferences = {
      execute: mock(() => Promise.resolve({ ...defaultPrefs, agencyFailed: false })),
    } as any;
    const useCase = new CreateNotificationUseCase(repository, getPreferences);

    const result = await useCase.execute({ type: NotificationType.AGENCY_FAILED, title: 'Line failed' });

    expect(repository.create).not.toHaveBeenCalled();
    expect(result).toBeNull();
  });
});
