import { describe, expect, it } from 'bun:test';
import { RemoteAccessSettingsEntity } from '@/server/lilka/remote-access/domain/entities/remote-access-settings.entity';
import { TelegramBotAdapter } from '@/server/lilka/remote-access/outbound/adapters/telegram-bot.adapter';

describe('TelegramBotAdapter', () => {
  it('polls allowed chats and ignores unknown chats', async () => {
    const sent: unknown[] = [];
    const fetchJson = async (url: string, body?: Record<string, unknown>) => {
      if (url.includes('getUpdates')) {
        return {
          ok: true,
          result: [
            { update_id: 1, message: { chat: { id: 'allowed' }, text: '/status' } },
            { update_id: 2, message: { chat: { id: 'blocked' }, text: '/status' } },
          ],
        };
      }
      sent.push(body);
      return { ok: true, result: {} };
    };

    const adapter = new TelegramBotAdapter();
    adapter.setFetchJsonForTest(fetchJson);
    const settings = new RemoteAccessSettingsEntity();
    settings.telegramBotToken = 'token';
    settings.telegramAllowedChatIds = ['allowed'];

    const received: string[] = [];
    await adapter.start(settings, async (message) => {
      received.push(`${message.chatId}:${message.text}`);
    });
    await adapter.pollOnce();
    await adapter.stop();

    expect(received).toEqual(['/status'].map((text) => `allowed:${text}`));
    expect(sent).toHaveLength(0);
  });
});
