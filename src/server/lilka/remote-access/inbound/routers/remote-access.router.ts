import { Input, Mutation, Query, Router, Subscription } from 'nestjs-trpc';
import {
  type SendTelegramTestMessage,
  SendTelegramTestMessageInput,
  type UpdateRemoteAccessSettings,
  UpdateRemoteAccessSettingsInput,
} from '../../domain/dtos/remote-access.dto';
import { GetRemoteAccessSettingsUseCase } from '../../domain/use-cases/get-remote-access-settings.use-case';
import { GetRemoteAccessStatusUseCase } from '../../domain/use-cases/get-remote-access-status.use-case';
import { SendTelegramTestMessageUseCase } from '../../domain/use-cases/send-telegram-test-message.use-case';
import { StartTelegramBotUseCase } from '../../domain/use-cases/start-telegram-bot.use-case';
import { StartTunnelUseCase } from '../../domain/use-cases/start-tunnel.use-case';
import { StopTelegramBotUseCase } from '../../domain/use-cases/stop-telegram-bot.use-case';
import { StopTunnelUseCase } from '../../domain/use-cases/stop-tunnel.use-case';
import { SubscribeRemoteAccessStatusUseCase } from '../../domain/use-cases/subscribe-remote-access-status.use-case';
import { UpdateRemoteAccessSettingsUseCase } from '../../domain/use-cases/update-remote-access-settings.use-case';
import { RemoteAccessFormatter } from '../formatters/remote-access.formatter';
import { RemoteAccessResponseDto } from '../response-dtos/remote-access.response-dto';

@Router({ alias: 'remoteAccessRouter' })
export class RemoteAccessRouter {
  constructor(
    private readonly getStatusUseCase: GetRemoteAccessStatusUseCase,
    private readonly getSettingsUseCase: GetRemoteAccessSettingsUseCase,
    private readonly updateSettingsUseCase: UpdateRemoteAccessSettingsUseCase,
    private readonly startTunnelUseCase: StartTunnelUseCase,
    private readonly stopTunnelUseCase: StopTunnelUseCase,
    private readonly startTelegramBotUseCase: StartTelegramBotUseCase,
    private readonly stopTelegramBotUseCase: StopTelegramBotUseCase,
    private readonly subscribeStatusUseCase: SubscribeRemoteAccessStatusUseCase,
    private readonly sendTelegramTestMessageUseCase: SendTelegramTestMessageUseCase,
    private readonly formatter: RemoteAccessFormatter,
  ) {}

  @Query({ output: RemoteAccessResponseDto.Status })
  getStatus() {
    return this.formatter.toStatusResponse(this.getStatusUseCase.execute());
  }

  @Subscription()
  async *subscribeStatus() {
    for await (const status of this.subscribeStatusUseCase.execute()) {
      yield this.formatter.toStatusResponse(status);
    }
  }

  @Query({ output: RemoteAccessResponseDto.Settings })
  getSettings() {
    return this.formatter.toSettingsResponse(this.getSettingsUseCase.execute());
  }

  @Mutation({ input: UpdateRemoteAccessSettingsInput, output: RemoteAccessResponseDto.Settings })
  updateSettings(@Input() input: UpdateRemoteAccessSettings) {
    return this.formatter.toSettingsResponse(this.updateSettingsUseCase.execute(input));
  }

  @Mutation({ output: RemoteAccessResponseDto.TunnelStatus })
  async startTunnel() {
    return this.formatter.toTunnelResponse(await this.startTunnelUseCase.execute());
  }

  @Mutation({ output: RemoteAccessResponseDto.TunnelStatus })
  async stopTunnel() {
    return this.formatter.toTunnelResponse(await this.stopTunnelUseCase.execute());
  }

  @Mutation({ output: RemoteAccessResponseDto.TelegramStatus })
  async startTelegramBot() {
    return this.formatter.toTelegramResponse(await this.startTelegramBotUseCase.execute());
  }

  @Mutation({ output: RemoteAccessResponseDto.TelegramStatus })
  async stopTelegramBot() {
    return this.formatter.toTelegramResponse(await this.stopTelegramBotUseCase.execute());
  }

  @Mutation({ input: SendTelegramTestMessageInput, output: RemoteAccessResponseDto.Success })
  sendTelegramTestMessage(@Input() input: SendTelegramTestMessage) {
    return this.sendTelegramTestMessageUseCase.execute(input);
  }
}
