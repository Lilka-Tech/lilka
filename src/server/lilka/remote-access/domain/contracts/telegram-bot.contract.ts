import { RemoteAccessSettingsEntity } from '../entities/remote-access-settings.entity';
import { TelegramBotStatusEntity } from '../entities/remote-access-status.entity';

export interface TelegramIncomingMessage {
  chatId: string;
  text: string;
}

export abstract class TelegramBotContract {
  abstract start(settings: RemoteAccessSettingsEntity, onMessage: (message: TelegramIncomingMessage) => Promise<void>): Promise<TelegramBotStatusEntity>;
  abstract stop(): Promise<TelegramBotStatusEntity>;
  abstract getStatus(): TelegramBotStatusEntity;
  abstract sendMessage(chatId: string, text: string): Promise<void>;
  abstract onStatusChange(listener: () => void): () => void;
}
