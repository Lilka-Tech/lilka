import { Injectable } from '@nestjs/common';
import { RemoteAccessSettingsEntity } from '../../domain/entities/remote-access-settings.entity';
import { RemoteAccessStatusEntity, TelegramBotStatusEntity, TunnelStatusEntity } from '../../domain/entities/remote-access-status.entity';

@Injectable()
export class RemoteAccessFormatter {
  toSettingsResponse(settings: RemoteAccessSettingsEntity) {
    return {
      ngrokBinaryPath: settings.ngrokBinaryPath,
      ngrokAuthToken: settings.ngrokAuthToken,
      ngrokRegion: settings.ngrokRegion,
      localPort: settings.localPort,
      mobileAccessToken: settings.mobileAccessToken,
      telegramBotToken: settings.telegramBotToken,
      telegramAllowedChatIds: settings.telegramAllowedChatIds,
      telegramTargetConversationId: settings.telegramTargetConversationId,
      telegramPollingIntervalMs: settings.telegramPollingIntervalMs,
    };
  }

  toStatusResponse(status: RemoteAccessStatusEntity) {
    return {
      tunnel: this.toTunnelResponse(status.tunnel),
      telegram: this.toTelegramResponse(status.telegram),
    };
  }

  toTunnelResponse(status: TunnelStatusEntity) {
    return {
      provider: status.provider,
      running: status.running,
      publicUrl: status.publicUrl,
      localUrl: status.localUrl,
      startedAt: status.startedAt,
      lastError: status.lastError,
    };
  }

  toTelegramResponse(status: TelegramBotStatusEntity) {
    return {
      running: status.running,
      lastError: status.lastError,
      lastUpdateId: status.lastUpdateId,
      startedAt: status.startedAt,
    };
  }
}
