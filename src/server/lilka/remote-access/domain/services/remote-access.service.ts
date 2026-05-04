import { Injectable } from '@nestjs/common';
import { RemoteConversationContract } from '../contracts/remote-conversation.contract';
import { TelegramBotContract, type TelegramIncomingMessage } from '../contracts/telegram-bot.contract';
import { TunnelProviderContract } from '../contracts/tunnel-provider.contract';
import type { SendTelegramTestMessage, UpdateRemoteAccessSettings } from '../dtos/remote-access.dto';
import { RemoteAccessSettingsEntity } from '../entities/remote-access-settings.entity';
import { RemoteAccessStatusEntity } from '../entities/remote-access-status.entity';
import { RemoteAccessStatusStreamService } from './remote-access-status-stream.service';

@Injectable()
export class RemoteAccessService {
  private settings = new RemoteAccessSettingsEntity();

  constructor(
    private readonly tunnelProvider: TunnelProviderContract,
    private readonly telegramBot: TelegramBotContract,
    private readonly remoteConversation: RemoteConversationContract,
    private readonly statusStream: RemoteAccessStatusStreamService,
  ) {
    this.tunnelProvider.onStatusChange(() => this.publishStatus());
    this.telegramBot.onStatusChange(() => this.publishStatus());
  }

  getSettings(): RemoteAccessSettingsEntity {
    return { ...this.settings, telegramAllowedChatIds: [...this.settings.telegramAllowedChatIds] };
  }

  updateSettings(input: UpdateRemoteAccessSettings): RemoteAccessSettingsEntity {
    this.settings = Object.assign(new RemoteAccessSettingsEntity(), this.settings, input);
    if (input.telegramAllowedChatIds) this.settings.telegramAllowedChatIds = input.telegramAllowedChatIds;
    return this.getSettings();
  }

  getStatus(): RemoteAccessStatusEntity {
    const status = new RemoteAccessStatusEntity();
    status.tunnel = this.tunnelProvider.getStatus();
    status.telegram = this.telegramBot.getStatus();
    return status;
  }

  subscribeStatus() {
    return this.statusStream.subscribe(this.getStatus());
  }

  async startTunnel() {
    const status = await this.tunnelProvider.start(this.settings);
    this.publishStatus();
    return status;
  }

  async stopTunnel() {
    const status = await this.tunnelProvider.stop();
    this.publishStatus();
    return status;
  }

  async startTelegramBot() {
    const status = await this.telegramBot.start(this.settings, (message) => this.handleTelegramMessage(message));
    this.publishStatus();
    return status;
  }

  async stopTelegramBot() {
    const status = await this.telegramBot.stop();
    this.publishStatus();
    return status;
  }

  async sendTelegramTestMessage(input: SendTelegramTestMessage) {
    await this.telegramBot.sendMessage(input.chatId, input.text);
    return { success: true };
  }

  private async handleTelegramMessage(message: TelegramIncomingMessage): Promise<void> {
    const text = message.text.trim();
    if (!text) return;

    if (text === '/help') {
      await this.telegramBot.sendMessage(message.chatId, 'Comandos: /status, /url, /chat <mensagem>, /stop');
      return;
    }

    if (text === '/status') {
      const status = this.getStatus();
      await this.telegramBot.sendMessage(
        message.chatId,
        `ngrok: ${status.tunnel.running ? 'online' : 'offline'}\ntelegram: ${status.telegram.running ? 'online' : 'offline'}`,
      );
      return;
    }

    if (text === '/url') {
      const publicUrl = this.tunnelProvider.getStatus().publicUrl;
      await this.telegramBot.sendMessage(message.chatId, publicUrl ? `${publicUrl}/mobile` : 'Nenhuma URL remota ativa.');
      return;
    }

    if (text === '/stop') {
      await this.stopTelegramBot();
      await this.telegramBot.sendMessage(message.chatId, 'Bot pausado.');
      return;
    }

    if (text.startsWith('/chat ')) {
      await this.routeChatMessage(message.chatId, text.slice('/chat '.length).trim());
      return;
    }

    await this.telegramBot.sendMessage(message.chatId, 'Comando não reconhecido. Use /help.');
  }

  private async routeChatMessage(chatId: string, prompt: string): Promise<void> {
    if (!prompt) {
      await this.telegramBot.sendMessage(chatId, 'Envie uma mensagem após /chat.');
      return;
    }
    if (!this.settings.telegramTargetConversationId) {
      await this.telegramBot.sendMessage(chatId, 'Selecione uma conversa alvo no Console antes de usar /chat.');
      return;
    }

    const response = await this.remoteConversation.sendMessage(this.settings.telegramTargetConversationId, prompt);
    await this.telegramBot.sendMessage(chatId, response || 'Mensagem enviada.');
  }

  private publishStatus(): void {
    this.statusStream.publish(this.getStatus());
  }
}
