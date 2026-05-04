import { EventEmitter } from 'node:events';
import { Injectable } from '@nestjs/common';
import { request } from 'undici';
import { TelegramBotContract, type TelegramIncomingMessage } from '../../domain/contracts/telegram-bot.contract';
import { RemoteAccessSettingsEntity } from '../../domain/entities/remote-access-settings.entity';
import { TelegramBotStatusEntity } from '../../domain/entities/remote-access-status.entity';

type FetchJson = (url: string, body?: Record<string, unknown>) => Promise<unknown>;

interface TelegramUpdate {
  updateId: number;
  message?: {
    chat?: { id?: number | string };
    text?: string;
  };
}

@Injectable()
export class TelegramBotAdapter extends TelegramBotContract {
  private status = new TelegramBotStatusEntity();
  private settings: RemoteAccessSettingsEntity | null = null;
  private onMessage: ((message: TelegramIncomingMessage) => Promise<void>) | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private fetchJson: FetchJson = TelegramBotAdapter.defaultFetchJson;
  private readonly emitter = new EventEmitter();

  setFetchJsonForTest(fetchJson: FetchJson): void {
    this.fetchJson = fetchJson;
  }

  async start(settings: RemoteAccessSettingsEntity, onMessage: (message: TelegramIncomingMessage) => Promise<void>): Promise<TelegramBotStatusEntity> {
    if (!settings.telegramBotToken) {
      this.status.lastError = 'Telegram bot token is required';
      this.emitStatusChange();
      return this.status;
    }
    this.settings = settings;
    this.onMessage = onMessage;
    this.status.running = true;
    this.status.startedAt = new Date();
    this.status.lastError = null;
    this.emitStatusChange();
    this.schedulePoll(0);
    return this.status;
  }

  async stop(): Promise<TelegramBotStatusEntity> {
    this.status.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.emitStatusChange();
    return this.status;
  }

  getStatus(): TelegramBotStatusEntity {
    return this.status;
  }

  onStatusChange(listener: () => void): () => void {
    this.emitter.on('status-change', listener);
    return () => this.emitter.off('status-change', listener);
  }

  async sendMessage(chatId: string, text: string): Promise<void> {
    if (!this.settings?.telegramBotToken) {
      this.status.lastError = 'Telegram bot token is required';
      this.emitStatusChange();
      return;
    }
    // biome-ignore lint/complexity/useLiteralKeys: Telegram Bot API expects chat_id.
    await this.fetchJson(this.telegramUrl('sendMessage'), { ['chat_id']: chatId, text });
  }

  async pollOnce(): Promise<void> {
    if (!this.settings?.telegramBotToken || !this.onMessage) return;
    const result = (await this.fetchJson(this.telegramUrl('getUpdates'), {
      offset: this.status.lastUpdateId == null ? undefined : this.status.lastUpdateId + 1,
      timeout: 0,
    })) as { ok?: boolean; result?: Array<Record<string, unknown> & Omit<TelegramUpdate, 'updateId'>> };

    if (!result.ok || !Array.isArray(result.result)) return;
    for (const update of result.result) {
      // biome-ignore lint/complexity/useLiteralKeys: Telegram Bot API returns update_id.
      this.status.lastUpdateId = Number(update['update_id']);
      this.emitStatusChange();
      const chatId = update.message?.chat?.id == null ? null : String(update.message.chat.id);
      const text = update.message?.text;
      if (!chatId || !text || !this.isAllowedChat(chatId)) continue;
      await this.onMessage({ chatId, text });
    }
  }

  private schedulePoll(delay: number): void {
    if (!this.status.running) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.pollOnce()
        .catch((error) => {
          this.status.lastError = error instanceof Error ? error.message : String(error);
          this.emitStatusChange();
        })
        .finally(() => this.schedulePoll(this.settings?.telegramPollingIntervalMs ?? 1500));
    }, delay);
  }

  private isAllowedChat(chatId: string): boolean {
    return Boolean(this.settings?.telegramAllowedChatIds.includes(chatId));
  }

  private telegramUrl(method: string): string {
    return `https://api.telegram.org/bot${this.settings?.telegramBotToken}/${method}`;
  }

  private static async defaultFetchJson(url: string, body?: Record<string, unknown>): Promise<unknown> {
    const response = await request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    });
    return response.body.json();
  }

  private emitStatusChange(): void {
    this.emitter.emit('status-change');
  }
}
