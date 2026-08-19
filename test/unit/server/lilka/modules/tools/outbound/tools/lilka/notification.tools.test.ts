import { describe, expect, it, mock } from 'bun:test';
import { NotificationTools } from '@/server/lilka/tools/outbound/tools/lilka/notification.tools';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';

function createNotificationTools() {
  const registeredTools = new Map<string, any>();
  const registry = {
    register: mock((name: string, definition: any) => registeredTools.set(name, definition)),
    get: mock((name: string) => registeredTools.get(name)),
  };
  const createNotificationUseCase = {
    execute: mock(async () => ({
      id: 'notification-1',
      title: 'Hello',
      type: NotificationType.AGENT_MESSAGE,
    })),
  };
  const queryNotificationsUseCase = {
    execute: mock(async () => []),
  };

  const tools = new NotificationTools(registry as any, createNotificationUseCase as any, queryNotificationsUseCase as any);
  tools.registerAll();

  return { registeredTools, createNotificationUseCase, queryNotificationsUseCase };
}

describe('NotificationTools', () => {
  it('registers send_notification', () => {
    const { registeredTools } = createNotificationTools();
    expect(registeredTools.has('send_notification')).toBe(true);
  });

  it('creates an agent message notification with defaults', async () => {
    const { registeredTools, createNotificationUseCase } = createNotificationTools();

    const result = await registeredTools.get('send_notification').execute({
      title: 'Review ready',
      description: 'The agency finished summarizing your document.',
    });

    expect(createNotificationUseCase.execute).toHaveBeenCalledWith({
      type: NotificationType.AGENT_MESSAGE,
      title: 'Review ready',
      description: 'The agency finished summarizing your document.',
      metadata: null,
    });
    expect(result).toMatchObject({ success: true, entity: 'notification', action: 'sent', id: 'notification-1' });
  });

  it('supports improvement proposal type and metadata', async () => {
    const { registeredTools, createNotificationUseCase } = createNotificationTools();

    await registeredTools.get('send_notification').execute({
      title: 'Skill suggestion',
      type: NotificationType.IMPROVEMENT_PROPOSAL,
      metadata: { skillId: 'skill-1' },
    });

    expect(createNotificationUseCase.execute).toHaveBeenCalledWith({
      type: NotificationType.IMPROVEMENT_PROPOSAL,
      title: 'Skill suggestion',
      description: null,
      metadata: { skillId: 'skill-1' },
    });
  });

  it('returns a failure when preferences block the notification', async () => {
    const { registeredTools, createNotificationUseCase } = createNotificationTools();
    createNotificationUseCase.execute.mockImplementation(async () => null);

    const result = await registeredTools.get('send_notification').execute({ title: 'Blocked' });

    expect(result).toMatchObject({ success: false, code: 'notification_disabled' });
  });
});
