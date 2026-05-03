import {
  RemoteAccessSettingsSchema,
  RemoteAccessStatusSchema,
  RemoteAccessSuccessSchema,
  TelegramBotStatusSchema,
  TunnelStatusSchema,
} from '../../domain/dtos/remote-access.dto';

export class RemoteAccessResponseDto {
  static Settings = RemoteAccessSettingsSchema;
  static Status = RemoteAccessStatusSchema;
  static TunnelStatus = TunnelStatusSchema;
  static TelegramStatus = TelegramBotStatusSchema;
  static Success = RemoteAccessSuccessSchema;
}
