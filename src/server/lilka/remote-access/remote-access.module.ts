import { Module } from '@nestjs/common';
import { ConversationsModule } from '../conversations/conversations.module';
import { RemoteConversationContract } from './domain/contracts/remote-conversation.contract';
import { TelegramBotContract } from './domain/contracts/telegram-bot.contract';
import { TunnelProviderContract } from './domain/contracts/tunnel-provider.contract';
import { RemoteAccessService } from './domain/services/remote-access.service';
import { RemoteAccessStatusStreamService } from './domain/services/remote-access-status-stream.service';
import { GetRemoteAccessSettingsUseCase } from './domain/use-cases/get-remote-access-settings.use-case';
import { GetRemoteAccessStatusUseCase } from './domain/use-cases/get-remote-access-status.use-case';
import { SendTelegramTestMessageUseCase } from './domain/use-cases/send-telegram-test-message.use-case';
import { StartTelegramBotUseCase } from './domain/use-cases/start-telegram-bot.use-case';
import { StartTunnelUseCase } from './domain/use-cases/start-tunnel.use-case';
import { StopTelegramBotUseCase } from './domain/use-cases/stop-telegram-bot.use-case';
import { StopTunnelUseCase } from './domain/use-cases/stop-tunnel.use-case';
import { SubscribeRemoteAccessStatusUseCase } from './domain/use-cases/subscribe-remote-access-status.use-case';
import { UpdateRemoteAccessSettingsUseCase } from './domain/use-cases/update-remote-access-settings.use-case';
import { RemoteAccessFormatter } from './inbound/formatters/remote-access.formatter';
import { RemoteAccessRouter } from './inbound/routers/remote-access.router';
import { NgrokTunnelAdapter } from './outbound/adapters/ngrok-tunnel.adapter';
import { RemoteConversationAdapter } from './outbound/adapters/remote-conversation.adapter';
import { TelegramBotAdapter } from './outbound/adapters/telegram-bot.adapter';

@Module({
  imports: [ConversationsModule],
  providers: [
    RemoteAccessService,
    RemoteAccessStatusStreamService,
    GetRemoteAccessStatusUseCase,
    GetRemoteAccessSettingsUseCase,
    SubscribeRemoteAccessStatusUseCase,
    UpdateRemoteAccessSettingsUseCase,
    StartTunnelUseCase,
    StopTunnelUseCase,
    StartTelegramBotUseCase,
    StopTelegramBotUseCase,
    SendTelegramTestMessageUseCase,
    RemoteAccessFormatter,
    RemoteAccessRouter,
    { provide: TunnelProviderContract, useClass: NgrokTunnelAdapter },
    { provide: TelegramBotContract, useClass: TelegramBotAdapter },
    { provide: RemoteConversationContract, useClass: RemoteConversationAdapter },
  ],
  exports: [RemoteAccessService],
})
export class RemoteAccessModule {}
