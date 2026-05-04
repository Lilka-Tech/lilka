import { describe, expect, it } from 'bun:test';
import { RemoteConversationContract } from '@/server/lilka/remote-access/domain/contracts/remote-conversation.contract';
import { TelegramBotContract, type TelegramIncomingMessage } from '@/server/lilka/remote-access/domain/contracts/telegram-bot.contract';
import { TunnelProviderContract } from '@/server/lilka/remote-access/domain/contracts/tunnel-provider.contract';
import { RemoteAccessSettingsEntity } from '@/server/lilka/remote-access/domain/entities/remote-access-settings.entity';
import {
  RemoteAccessStatusEntity,
  TelegramBotStatusEntity,
  TunnelStatusEntity,
} from '@/server/lilka/remote-access/domain/entities/remote-access-status.entity';
import { RemoteAccessService } from '@/server/lilka/remote-access/domain/services/remote-access.service';
import { RemoteAccessStatusStreamService } from '@/server/lilka/remote-access/domain/services/remote-access-status-stream.service';

class FakeTunnelProvider extends TunnelProviderContract {
  status = new TunnelStatusEntity();
  listeners: Array<() => void> = [];

  async start(settings: RemoteAccessSettingsEntity) {
    this.status.running = true;
    this.status.localUrl = `http://localhost:${settings.localPort}`;
    this.status.publicUrl = 'https://fake.ngrok-free.app';
    this.emitStatusChange();
    return this.status;
  }

  async stop() {
    this.status.running = false;
    this.emitStatusChange();
    return this.status;
  }

  getStatus() {
    return this.status;
  }

  onStatusChange(listener: () => void) {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((item) => item !== listener);
    };
  }

  private emitStatusChange() {
    for (const listener of this.listeners) listener();
  }
}

class FakeTelegramBot extends TelegramBotContract {
  status = new TelegramBotStatusEntity();
  sent: Array<{ chatId: string; text: string }> = [];
  onMessage: ((message: TelegramIncomingMessage) => Promise<void>) | null = null;
  listeners: Array<() => void> = [];

  async start(_settings: RemoteAccessSettingsEntity, onMessage: (message: TelegramIncomingMessage) => Promise<void>) {
    this.status.running = true;
    this.onMessage = onMessage;
    this.emitStatusChange();
    return this.status;
  }

  async stop() {
    this.status.running = false;
    this.emitStatusChange();
    return this.status;
  }

  getStatus() {
    return this.status;
  }

  async sendMessage(chatId: string, text: string) {
    this.sent.push({ chatId, text });
  }

  onStatusChange(listener: () => void) {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((item) => item !== listener);
    };
  }

  private emitStatusChange() {
    for (const listener of this.listeners) listener();
  }
}

class FakeRemoteConversation extends RemoteConversationContract {
  last: { conversationId: string; prompt: string } | null = null;

  async sendMessage(conversationId: string, prompt: string) {
    this.last = { conversationId, prompt };
    return `reply:${prompt}`;
  }
}

class FakeStatusStream {
  published: RemoteAccessStatusEntity[] = [];

  publish(status: RemoteAccessStatusEntity) {
    this.published.push(status);
  }

  async *subscribe(initialStatus: RemoteAccessStatusEntity) {
    yield initialStatus;
  }
}

const createService = (statusStream = new FakeStatusStream()) => ({
  service: new RemoteAccessService(
    new FakeTunnelProvider(),
    new FakeTelegramBot(),
    new FakeRemoteConversation(),
    statusStream as unknown as RemoteAccessStatusStreamService,
  ),
  statusStream,
});

describe('RemoteAccessService', () => {
  it('starts and stops the ngrok tunnel provider', async () => {
    const { service } = createService();

    const started = await service.startTunnel();
    expect(started.running).toBe(true);
    expect(started.publicUrl).toBe('https://fake.ngrok-free.app');

    const stopped = await service.stopTunnel();
    expect(stopped.running).toBe(false);
  });

  it('routes Telegram /chat messages to the configured conversation', async () => {
    const telegram = new FakeTelegramBot();
    const conversation = new FakeRemoteConversation();
    const service = new RemoteAccessService(
      new FakeTunnelProvider(),
      telegram,
      conversation,
      new FakeStatusStream() as unknown as RemoteAccessStatusStreamService,
    );
    service.updateSettings({ telegramTargetConversationId: '11111111-1111-4111-8111-111111111111' });

    await service.startTelegramBot();
    await telegram.onMessage?.({ chatId: '123', text: '/chat hello' });

    expect(conversation.last).toEqual({ conversationId: '11111111-1111-4111-8111-111111111111', prompt: 'hello' });
    expect(telegram.sent.at(-1)).toEqual({ chatId: '123', text: 'reply:hello' });
  });

  it('publishes status when remote access state changes', async () => {
    const { service, statusStream } = createService();

    await service.startTunnel();

    expect(statusStream.published.at(-1)?.tunnel.running).toBe(true);
  });
});
