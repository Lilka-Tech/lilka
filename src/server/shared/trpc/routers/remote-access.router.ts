import { t, publicProcedure } from "../trpc-instance";
import { RemoteAccessResponseDto } from "@/server/lilka/remote-access/inbound/response-dtos/remote-access.response-dto";
import { UpdateRemoteAccessSettingsInput, SendTelegramTestMessageInput } from "@/server/lilka/remote-access/domain/dtos/remote-access.dto";

export const remoteAccessRouter = t.router({
  getStatus: publicProcedure
    .output(RemoteAccessResponseDto.Status)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  subscribeStatus: publicProcedure
    .subscription(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  getSettings: publicProcedure
    .output(RemoteAccessResponseDto.Settings)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  updateSettings: publicProcedure
    .input(UpdateRemoteAccessSettingsInput)
    .output(RemoteAccessResponseDto.Settings)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  startTunnel: publicProcedure
    .output(RemoteAccessResponseDto.TunnelStatus)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  stopTunnel: publicProcedure
    .output(RemoteAccessResponseDto.TunnelStatus)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  startTelegramBot: publicProcedure
    .output(RemoteAccessResponseDto.TelegramStatus)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  stopTelegramBot: publicProcedure
    .output(RemoteAccessResponseDto.TelegramStatus)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  sendTelegramTestMessage: publicProcedure
    .input(SendTelegramTestMessageInput)
    .output(RemoteAccessResponseDto.Success)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
