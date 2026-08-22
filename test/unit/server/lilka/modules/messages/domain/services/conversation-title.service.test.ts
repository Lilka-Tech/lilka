import { describe, expect, it } from 'bun:test';
import { ConversationTitleService } from '@/server/lilka/messages/domain/services/conversation-title.service';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';

function createSettings(overrides: Partial<UserSettingsEntity> = {}): UserSettingsEntity {
  return {
    id: 'settings-1',
    defaultTemperature: 0.7,
    defaultTimeout: 120000,
    chatTitleEnabled: true,
    chatTitleTriggerMessage: 1,
    chatTitleRegenerateEvery: null,
    taskTitleEnabled: true,
    taskTitleTriggerMessage: 1,
    taskTitleRegenerateEvery: null,
    ...overrides,
  } as UserSettingsEntity;
}

function createService(): ConversationTitleService {
  return new ConversationTitleService(
    {} as any, // aiContract
    {} as any, // agentService
    {} as any, // userSettingsService
    {} as any, // conversationService
    { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as any, // logger
  );
}

describe('ConversationTitleService', () => {
  describe('shouldGenerateTitle', () => {
    const service = createService();

    it('returns true on trigger message for chat', () => {
      const settings = createSettings({ chatTitleTriggerMessage: 1 });
      expect(service.shouldGenerateTitle(settings, 1, false)).toBe(true);
    });

    it('returns true on trigger message for task', () => {
      const settings = createSettings({ taskTitleTriggerMessage: 2 });
      expect(service.shouldGenerateTitle(settings, 2, true)).toBe(true);
    });

    it('returns false before trigger message', () => {
      const settings = createSettings({ chatTitleTriggerMessage: 3 });
      expect(service.shouldGenerateTitle(settings, 1, false)).toBe(false);
      expect(service.shouldGenerateTitle(settings, 2, false)).toBe(false);
    });

    it('returns false after trigger message without regeneration', () => {
      const settings = createSettings({ chatTitleTriggerMessage: 1, chatTitleRegenerateEvery: null });
      expect(service.shouldGenerateTitle(settings, 2, false)).toBe(false);
      expect(service.shouldGenerateTitle(settings, 5, false)).toBe(false);
    });

    it('returns false when disabled for chat', () => {
      const settings = createSettings({ chatTitleEnabled: false });
      expect(service.shouldGenerateTitle(settings, 1, false)).toBe(false);
    });

    it('returns false when disabled for task', () => {
      const settings = createSettings({ taskTitleEnabled: false });
      expect(service.shouldGenerateTitle(settings, 1, true)).toBe(false);
    });

    it('regenerates at correct intervals', () => {
      const settings = createSettings({ chatTitleTriggerMessage: 1, chatTitleRegenerateEvery: 5 });
      // trigger at 1
      expect(service.shouldGenerateTitle(settings, 1, false)).toBe(true);
      // 1 + 5 = 6
      expect(service.shouldGenerateTitle(settings, 6, false)).toBe(true);
      // 1 + 10 = 11
      expect(service.shouldGenerateTitle(settings, 11, false)).toBe(true);
      // not aligned
      expect(service.shouldGenerateTitle(settings, 3, false)).toBe(false);
      expect(service.shouldGenerateTitle(settings, 7, false)).toBe(false);
    });

    it('regenerates with non-1 trigger message', () => {
      const settings = createSettings({ chatTitleTriggerMessage: 3, chatTitleRegenerateEvery: 4 });
      // trigger at 3
      expect(service.shouldGenerateTitle(settings, 3, false)).toBe(true);
      // 3 + 4 = 7
      expect(service.shouldGenerateTitle(settings, 7, false)).toBe(true);
      // 3 + 8 = 11
      expect(service.shouldGenerateTitle(settings, 11, false)).toBe(true);
      // not aligned
      expect(service.shouldGenerateTitle(settings, 5, false)).toBe(false);
      expect(service.shouldGenerateTitle(settings, 8, false)).toBe(false);
    });

    it('uses task settings when isTask is true', () => {
      const settings = createSettings({
        chatTitleEnabled: false,
        chatTitleTriggerMessage: 1,
        taskTitleEnabled: true,
        taskTitleTriggerMessage: 2,
        taskTitleRegenerateEvery: 3,
      });
      // chat disabled
      expect(service.shouldGenerateTitle(settings, 1, false)).toBe(false);
      // task enabled, trigger at 2
      expect(service.shouldGenerateTitle(settings, 1, true)).toBe(false);
      expect(service.shouldGenerateTitle(settings, 2, true)).toBe(true);
      // task regen at 2 + 3 = 5
      expect(service.shouldGenerateTitle(settings, 5, true)).toBe(true);
    });
  });
});
