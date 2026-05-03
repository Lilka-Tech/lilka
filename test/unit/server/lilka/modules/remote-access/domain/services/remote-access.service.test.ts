import { describe, expect, it } from 'bun:test';
import { RemoteConversationContract } from '@/server/lilka/remote-access/domain/contracts/remote-conversation.contract';
import { TelegramBotContract, type TelegramIncomingMessage } from '@/server/lilka/remote-access/domain/contracts/telegram-bot.contract';
import { TunnelProviderContract } from '@/server/lilka/remote-access/domain/contracts/tunnel-provider.contract';
import { RemoteAccessSettingsEntity } from '@/server/lilka/remote-access/domain/entities/remote-access-settings.entity';
import { TelegramBotStatusEntity, TunnelStatusEntity } from '@/server/lilka/remote-access/domain/entities/remote-access-status.entity';
import { RemoteAccessService } from '@/server/lilka/remote-access/domain/services/remote-access.service';

class FakeTunnelProvider extends TunnelProviderContract {
  status = new TunnelStatusEntity();

  async start(settings: RemoteAccessSettingsEntity) {
    this.status.running = true;
    this.status.localUrl = `http://localhost:${settings.localPort}`;
    this.status.publicUrl = 'https://fake.ngrok-free.app';
    return this.status;
  }

  async stop() {
    this.status.running = false;
    return this.status;
  }

  getStatus() {
    return this.status;
  }
}

class FakeTelegramBot extends TelegramBotContract {
  status = new TelegramBotStatusEntity();
  sent: Array<{ chatId: string; text: string }> = [];
  onMessage: ((message: TelegramIncomingMessage) => Promise<void>) | null = null;

  async start(_settings: RemoteAccessSettingsEntity, onMessage: (message: TelegramIncomingMessage) => Promise<void>) {
    this.status.running = true;
    this.onMessage = onMessage;
    return this.status;
  }

  async stop() {
    this.status.running = false;
    return this.status;
  }

  getStatus() {
    return this.status;
  }

  async sendMessage(chatId: string, text: string) {
    this.sent.push({ chatId, text });
  }
}

class FakeRemoteConversation extends RemoteConversationContract {
  last: { conversationId: string; prompt: string } | null = null;

  async sendMessage(conversationId: string, prompt: string) {
    this.last = { conversationId, prompt };
    return `reply:${prompt}`;
  }
}

describe('RemoteAccessService', () => {
  it('starts and stops the ngrok tunnel provider', async () => {
    const service = new RemoteAccessService(new FakeTunnelProvider(), new FakeTelegramBot(), new FakeRemoteConversation());

    const started = await service.startTunnel();
    expect(started.running).toBe(true);
    expect(started.publicUrl).toBe('https://fake.ngrok-free.app');

    const stopped = await service.stopTunnel();
    expect(stopped.running).toBe(false);
  });

  it('routes Telegram /chat messages to the configured conversation', async () => {
    const telegram = new FakeTelegramBot();
    const conversation = new FakeRemoteConversation();
    const service = new RemoteAccessService(new FakeTunnelProvider(), telegram, conversation);
    service.updateSettings({ telegramTargetConversationId: '11111111-1111-4111-8111-111111111111' });

    await service.startTelegramBot();
    await telegram.onMessage?.({ chatId: '123', text: '/chat hello' });

    expect(conversation.last).toEqual({ conversationId: '11111111-1111-4111-8111-111111111111', prompt: 'hello' });
    expect(telegram.sent.at(-1)).toEqual({ chatId: '123', text: 'reply:hello' });
  });
});
